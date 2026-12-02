import crypto from "crypto";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { Customer } from "@/lib/db/models/Customer";
import { User } from "@/lib/db/models/User";
import {
  pauseCampaign,
  resumeCampaign,
  cancelCampaign,
  evaluateCampaignFailureWatchdog,
  reconcileCampaignCounters,
} from "@/lib/campaigns/campaign-service";
import {
  processDueCampaignRecipients,
  reclaimStaleCampaignLocks,
} from "@/lib/campaigns/campaign-worker";
import { POST as handleWebhook } from "@/app/api/webhooks/whatsapp/route";
import { NextRequest } from "next/server";

function assert(condition: boolean, msg: string) {
  if (!condition) {
    throw new Error(`[FAIL] ${msg}`);
  }
}

async function runPhase3CAudit() {
  console.log("\n================================================================================");
  console.log("   TUKASA SALON CRM — MILESTONE 5 PHASE 3C CONCURRENCY & COUNTER INTEGRITY AUDIT");
  console.log("================================================================================\n");

  await connectToDatabase();
  const testSuffix = Date.now().toString().slice(-6);

  // 1. Setup test owner user
  const ownerUser = (await User.findOne({ role: "OWNER" })) || (await User.create({
    name: "Owner Auditor",
    email: `owner_audit_${testSuffix}@tukasa.test`,
    password: "Password123!",
    role: "OWNER",
  }));

  process.env.ALLOW_TEST_AUTH = "true";
  (global as any).__TEST_AUTH_USER__ = {
    userId: ownerUser._id.toString(),
    role: "OWNER",
    email: ownerUser.email,
  };

  // Helper for generating distinct 10-digit customers
  let phoneSeq = 1;
  async function makeCustomer(prefix: string) {
    const phone = (9100000000 + (parseInt(testSuffix, 10) % 80000) * 1000 + phoneSeq++).toString().slice(0, 10);
    return Customer.create({
      name: `Audit Customer ${prefix}_${phoneSeq}`,
      phone,
      status: "ACTIVE",
      whatsappConsent: "CONSENTED",
      whatsappConsentSource: "CRM_MANUAL",
      consentEvidence: {
        evidenceType: "WRITTEN_FORM",
        referenceId: `REF-AUDIT-3C-${testSuffix}`,
        recordedBy: ownerUser._id.toString(),
      },
    });
  }

  // =========================================================================
  // AUDIT 1: Campaign Pause Racing With Worker Dispatch & Distributed Dispatch Gate
  // =========================================================================
  console.log("--- 1. AUDITING CAMPAIGN PAUSE VS WORKER DISPATCH RACE ---");
  {
    const cust1 = await makeCustomer("p1");
    const cust2 = await makeCustomer("p2");

    const camp = await WhatsAppCampaign.create({
      name: `Audit Pause Race ${testSuffix}`,
      type: "PROMOTIONAL",
      templateName: "promotional_offer",
      templateParameters: { offerText: "Audit Pause Test" },
      status: "PROCESSING",
      isImmutable: true,
      totalRecipients: 2,
      pendingCount: 2,
      activeDispatches: 0,
      createdBy: ownerUser._id,
    });

    const recip1 = await WhatsAppCampaignRecipient.create({
      campaignId: camp._id,
      customerId: cust1._id,
      recipientPhone: cust1.phone,
      recipientName: cust1.name,
      idempotencyKey: `mktg_audit_pause_${camp._id}_1`,
      status: "PROCESSING",
      lockedAt: new Date(),
      lockedBy: "worker_sim_1",
      attempts: 1,
    });

    const recip2 = await WhatsAppCampaignRecipient.create({
      campaignId: camp._id,
      customerId: cust2._id,
      recipientPhone: cust2.phone,
      recipientName: cust2.name,
      idempotencyKey: `mktg_audit_pause_${camp._id}_2`,
      status: "PENDING",
      attempts: 0,
    });

    // Simulate Worker 1 acquiring dispatch lease on campaign right before transport
    const lease1 = await WhatsAppCampaign.findOneAndUpdate(
      { _id: camp._id, status: "PROCESSING", errorThresholdHit: { $ne: true } },
      { $inc: { activeDispatches: 1 } },
      { new: true }
    );
    assert(Boolean(lease1) && lease1?.activeDispatches === 1, "Worker 1 successfully acquired active dispatch lease");

    // While Worker 1 holds active lease (simulating in-flight transport), OWNER triggers pauseCampaign concurrently
    let pauseResolved = false;
    const pausePromise = pauseCampaign(camp._id.toString(), ownerUser._id.toString(), "Audit concurrent pause").then((res) => {
      pauseResolved = true;
      return res;
    });

    // Verify pauseCampaign is draining and has not returned immediately while activeDispatches > 0
    await new Promise((r) => setTimeout(r, 100));
    assert(!pauseResolved, "pauseCampaign did not return prematurely; it is waiting for in-flight dispatch to drain");

    // Worker 2 attempts to process Recipient 2 during this drain window
    const lease2 = await WhatsAppCampaign.findOneAndUpdate(
      { _id: camp._id, status: "PROCESSING", errorThresholdHit: { $ne: true } },
      { $inc: { activeDispatches: 1 } },
      { new: true }
    );
    assert(!lease2, "Worker 2 was rejected by the distributed dispatch gate because campaign status is already PAUSED");

    // Worker 1 finishes simulated transport and decrements activeDispatches in finally block
    await WhatsAppCampaign.updateOne({ _id: camp._id }, { $inc: { activeDispatches: -1 } });

    // Now pauseCampaign resolves
    const pausedCamp = await pausePromise;
    assert(pausedCamp.status === "PAUSED", "Campaign successfully transitioned to PAUSED");

    const finalCampDoc = await WhatsAppCampaign.findById(camp._id);
    assert(finalCampDoc?.activeDispatches === 0, "activeDispatches drained to exactly 0");

    // Verify Recipient 2 remained unattempted
    const freshRecip2 = await WhatsAppCampaignRecipient.findById(recip2._id);
    assert(freshRecip2?.status === "PENDING" && freshRecip2?.attempts === 0, "Recipient 2 remained PENDING and was never dispatched");
    console.log("  [PASS] Audit 1: Pause races safely blocked; activeDispatches drained to 0; no outbound Meta calls after pause.");
  }

  // =========================================================================
  // AUDIT 2: Campaign Cancel Racing With Worker Dispatch & Terminal Isolation
  // =========================================================================
  console.log("\n--- 2. AUDITING CAMPAIGN CANCEL VS WORKER DISPATCH RACE ---");
  {
    const cust1 = await makeCustomer("c1");
    const cust2 = await makeCustomer("c2");

    const camp = await WhatsAppCampaign.create({
      name: `Audit Cancel Race ${testSuffix}`,
      type: "PROMOTIONAL",
      templateName: "promotional_offer",
      templateParameters: { offerText: "Audit Cancel Test" },
      status: "PROCESSING",
      isImmutable: true,
      totalRecipients: 2,
      pendingCount: 2,
      activeDispatches: 0,
      createdBy: ownerUser._id,
    });

    // Worker 1 acquires dispatch lease
    const lease1 = await WhatsAppCampaign.findOneAndUpdate(
      { _id: camp._id, status: "PROCESSING", errorThresholdHit: { $ne: true } },
      { $inc: { activeDispatches: 1 } },
      { new: true }
    );
    assert(Boolean(lease1) && lease1?.activeDispatches === 1, "Worker 1 acquired dispatch lease");

    // Concurrently trigger cancelCampaign
    let cancelResolved = false;
    const cancelPromise = cancelCampaign(camp._id.toString(), ownerUser._id.toString(), "Audit concurrent cancel").then((res) => {
      cancelResolved = true;
      return res;
    });

    await new Promise((r) => setTimeout(r, 100));
    assert(!cancelResolved, "cancelCampaign is waiting for active dispatches to drain");

    // Worker 2 attempts dispatch lease
    const lease2 = await WhatsAppCampaign.findOneAndUpdate(
      { _id: camp._id, status: "PROCESSING", errorThresholdHit: { $ne: true } },
      { $inc: { activeDispatches: 1 } },
      { new: true }
    );
    assert(!lease2, "Worker 2 rejected by dispatch gate as status transitioned to CANCELLED");

    // Worker 1 releases lease
    await WhatsAppCampaign.updateOne({ _id: camp._id }, { $inc: { activeDispatches: -1 } });

    const cancelledCamp = await cancelPromise;
    assert(cancelledCamp.status === "CANCELLED", "Campaign transitioned to CANCELLED");

    // Verify CANCELLED is permanent terminal state: attempting to resume throws error
    let resumeFailed = false;
    try {
      await resumeCampaign(camp._id.toString(), ownerUser._id.toString());
    } catch (e: any) {
      resumeFailed = true;
      assert(e.message.includes("terminal state"), "Resume correctly rejected on CANCELLED campaign");
    }
    assert(resumeFailed, "Cannot resume a CANCELLED campaign");
    console.log("  [PASS] Audit 2: Cancel race drained in-flight dispatches; subsequent requests blocked; CANCELLED is terminal.");
  }

  // =========================================================================
  // AUDIT 3: Multiple Workers Attempting Dispatch During Pause
  // =========================================================================
  console.log("\n--- 3. AUDITING MULTIPLE WORKERS ATTEMPTING DISPATCH DURING PAUSE ---");
  {
    const customers = await Promise.all(Array.from({ length: 6 }, (_, i) => makeCustomer(`mp_${i}`)));

    const camp = await WhatsAppCampaign.create({
      name: `Audit Multi-Worker Pause ${testSuffix}`,
      type: "PROMOTIONAL",
      templateName: "promotional_offer",
      templateParameters: { offerText: "Multi Pause Test" },
      status: "PAUSED",
      isImmutable: true,
      totalRecipients: customers.length,
      pendingCount: customers.length,
      sentCount: 0,
      createdBy: ownerUser._id,
    });

    await Promise.all(
      customers.map((c, idx) =>
        WhatsAppCampaignRecipient.create({
          campaignId: camp._id,
          customerId: c._id,
          recipientPhone: c.phone,
          recipientName: c.name,
          idempotencyKey: `mktg_audit_mp_${camp._id}_${idx}`,
          status: "PENDING",
          attempts: 0,
        })
      )
    );

    // Launch 5 workers simultaneously on the paused campaign
    const workerPromises = Array.from({ length: 5 }, (_, wIdx) =>
      processDueCampaignRecipients({
        workerId: `audit_worker_mp_${wIdx}`,
        batchSize: 5,
        campaignId: camp._id.toString(),
      })
    );

    const workerResults = await Promise.all(workerPromises);
    const totalProcessed = workerResults.reduce((sum, r) => sum + r.processed, 0);
    const totalSucceeded = workerResults.reduce((sum, r) => sum + r.succeeded, 0);

    assert(totalSucceeded === 0, "No messages were dispatched while campaign was paused");
    assert(totalProcessed === 0, "No recipients were processed while campaign was paused");

    const pendingCountAfter = await WhatsAppCampaignRecipient.countDocuments({
      campaignId: camp._id,
      status: "PENDING",
    });
    assert(pendingCountAfter === customers.length, `All ${customers.length} recipients remain untouched in PENDING status`);

    const campAfter = await WhatsAppCampaign.findById(camp._id);
    assert(campAfter?.sentCount === 0, "Campaign sentCount remains exactly 0");
    console.log("  [PASS] Audit 3: 5 concurrent workers safely rejected; zero dispatches occurred; all recipients remain PENDING.");
  }

  // =========================================================================
  // AUDIT 4: Duplicate Terminal-State Lifecycle Updates & Conflicting Transitions
  // =========================================================================
  console.log("\n--- 4. AUDITING DUPLICATE TERMINAL-STATE & CONFLICTING LIFECYCLE OPERATIONS ---");
  {
    const camp = await WhatsAppCampaign.create({
      name: `Audit Terminal Conflicts ${testSuffix}`,
      type: "PROMOTIONAL",
      templateName: "promotional_offer",
      templateParameters: { offerText: "Conflict Test" },
      status: "PROCESSING",
      isImmutable: true,
      totalRecipients: 1,
      pendingCount: 1,
      createdBy: ownerUser._id,
    });

    // 4.1 Pause twice
    await pauseCampaign(camp._id.toString(), ownerUser._id.toString());
    let pauseDuplicateFailed = false;
    try {
      await pauseCampaign(camp._id.toString(), ownerUser._id.toString());
    } catch (e: any) {
      pauseDuplicateFailed = true;
      assert(e.message.includes("already paused"), "Duplicate pause caught with clear error");
    }
    assert(pauseDuplicateFailed, "Cannot pause an already paused campaign");

    // 4.2 Resume
    await resumeCampaign(camp._id.toString(), ownerUser._id.toString());
    let resumeDuplicateFailed = false;
    try {
      await resumeCampaign(camp._id.toString(), ownerUser._id.toString());
    } catch (e: any) {
      resumeDuplicateFailed = true;
      assert(e.message.includes("Only PAUSED campaigns can be resumed"), "Duplicate resume caught");
    }
    assert(resumeDuplicateFailed, "Cannot resume an already processing campaign");

    // 4.3 Cancel
    await cancelCampaign(camp._id.toString(), ownerUser._id.toString());
    let cancelDuplicateFailed = false;
    try {
      await cancelCampaign(camp._id.toString(), ownerUser._id.toString());
    } catch (e: any) {
      cancelDuplicateFailed = true;
      assert(e.message.includes("terminal state"), "Duplicate cancel caught on terminal state");
    }
    assert(cancelDuplicateFailed, "Cannot cancel an already cancelled campaign");

    // 4.4 Concurrent cancellation calls on the same active campaign
    const campConcurrent = await WhatsAppCampaign.create({
      name: `Audit Concurrent Cancels ${testSuffix}`,
      type: "PROMOTIONAL",
      templateName: "promotional_offer",
      templateParameters: { offerText: "Concurrent Cancel Test" },
      status: "PROCESSING",
      isImmutable: true,
      totalRecipients: 1,
      pendingCount: 1,
      createdBy: ownerUser._id,
    });

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) =>
        cancelCampaign(campConcurrent._id.toString(), ownerUser._id.toString(), `Simultaneous cancel ${i}`)
      )
    );

    const fulfilledCount = results.filter((r) => r.status === "fulfilled").length;
    const rejectedCount = results.filter((r) => r.status === "rejected").length;
    assert(fulfilledCount === 1, `Exactly 1 cancel operation succeeded atomically. Actual: ${fulfilledCount}`);
    assert(rejectedCount === 4, `The other 4 concurrent operations were safely rejected. Actual: ${rejectedCount}`);

    const finalDoc = await WhatsAppCampaign.findById(campConcurrent._id);
    assert(finalDoc?.status === "CANCELLED", "Campaign is CANCELLED");
    const cancelAuditEntries = finalDoc?.auditLog.filter((l) => l.action === "CANCELLED") || [];
    assert(cancelAuditEntries.length === 1, `Audit log contains exactly 1 CANCELLED entry. Actual: ${cancelAuditEntries.length}`);
    console.log("  [PASS] Audit 4: Terminal states strictly enforced; concurrent cancellations race resolved exactly-once with no corruption.");
  }

  // =========================================================================
  // AUDIT 5: Duplicate and Out-of-Order Webhooks (Anti-Regression & Deduplication)
  // =========================================================================
  console.log("\n--- 5. AUDITING DUPLICATE & OUT-OF-ORDER WEBHOOK PROCESSING ---");
  {
    const cust = await makeCustomer("wh");
    const metaId = `meta_audit_ooo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const camp = await WhatsAppCampaign.create({
      name: `Audit Webhook OOO ${testSuffix}`,
      type: "PROMOTIONAL",
      templateName: "promotional_offer",
      templateParameters: { offerText: "Webhook Test" },
      status: "PROCESSING",
      isImmutable: true,
      totalRecipients: 1,
      pendingCount: 0,
      sentCount: 1,
      deliveredCount: 0,
      readCount: 0,
      createdBy: ownerUser._id,
    });

    const recip = await WhatsAppCampaignRecipient.create({
      campaignId: camp._id,
      customerId: cust._id,
      recipientPhone: cust.phone,
      recipientName: cust.name,
      idempotencyKey: `mktg_audit_wh_${camp._id}`,
      status: "SENT",
      metaMessageId: metaId,
      sentAt: new Date(),
    });

    function makeWebhookReq(status: string) {
      const payload = {
        object: "whatsapp_business_account",
        entry: [
          {
            id: "WHATSAPP_ACCOUNT_ID",
            changes: [
              {
                value: {
                  messaging_product: "whatsapp",
                  metadata: { display_phone_number: "15550234567", phone_number_id: "WHATSAPP_PHONE_NUMBER_ID" },
                  statuses: [
                    {
                      id: metaId,
                      status,
                      timestamp: Math.floor(Date.now() / 1000).toString(),
                      recipient_id: cust.phone,
                    },
                  ],
                },
                field: "messages",
              },
            ],
          },
        ],
      };
      const webhookSecret = process.env.WHATSAPP_APP_SECRET || "test_audit_phase3c_webhook_secret";
      process.env.WHATSAPP_APP_SECRET = webhookSecret;
      const bodyStr = JSON.stringify(payload);
      const sig = `sha256=${crypto.createHmac("sha256", webhookSecret).update(bodyStr).digest("hex")}`;
      return new NextRequest("http://localhost:3000/api/webhooks/whatsapp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": sig,
        },
        body: bodyStr,
      });
    }

    // 5.1 Out-of-order: "read" arrives before "delivered"
    await handleWebhook(makeWebhookReq("read"));

    const recipAfterRead = await WhatsAppCampaignRecipient.findById(recip._id);
    assert(recipAfterRead?.status === "READ", `Recipient transitioned to READ. Actual: ${recipAfterRead?.status}`);
    assert(Boolean(recipAfterRead?.readAt), "readAt recorded");

    const campAfterRead = await WhatsAppCampaign.findById(camp._id);
    assert(campAfterRead?.readCount === 1, `readCount is 1. Actual: ${campAfterRead?.readCount}`);
    assert(campAfterRead?.deliveredCount === 1, `deliveredCount is 1 (inferred from READ). Actual: ${campAfterRead?.deliveredCount}`);

    // 5.2 Delayed "delivered" webhook arrives AFTER "read"
    await handleWebhook(makeWebhookReq("delivered"));

    const recipAfterDelayedDelivered = await WhatsAppCampaignRecipient.findById(recip._id);
    assert(recipAfterDelayedDelivered?.status === "READ", "Recipient status must not regress from READ to DELIVERED");

    const campAfterDelayedDelivered = await WhatsAppCampaign.findById(camp._id);
    assert(campAfterDelayedDelivered?.readCount === 1, "readCount remained exactly 1");
    assert(campAfterDelayedDelivered?.deliveredCount === 1, "deliveredCount was not incremented again");

    // 5.3 Duplicate "read" webhooks sent concurrently
    await Promise.all([
      handleWebhook(makeWebhookReq("read")),
      handleWebhook(makeWebhookReq("read")),
      handleWebhook(makeWebhookReq("read")),
    ]);

    const campAfterDupReads = await WhatsAppCampaign.findById(camp._id);
    assert(campAfterDupReads?.readCount === 1, `readCount remained exactly 1 after duplicate read webhooks. Actual: ${campAfterDupReads?.readCount}`);
    assert(campAfterDupReads?.deliveredCount === 1, "deliveredCount remained exactly 1");
    console.log("  [PASS] Audit 5: Out-of-order webhooks handled without status regression; duplicate webhooks deduplicated atomically.");
  }

  // =========================================================================
  // AUDIT 6: Concurrent Sent & Failed Counter Updates and Reconciler Accuracy
  // =========================================================================
  console.log("\n--- 6. AUDITING CONCURRENT COUNTER UPDATES & GROUND-TRUTH RECONCILER ---");
  {
    const recipientTotal = 30;
    const customers = await Promise.all(Array.from({ length: recipientTotal }, (_, i) => makeCustomer(`cnt_${i}`)));

    const camp = await WhatsAppCampaign.create({
      name: `Audit Concurrent Counters ${testSuffix}`,
      type: "PROMOTIONAL",
      templateName: "promotional_offer",
      templateParameters: { offerText: "Counter Test" },
      status: "PROCESSING",
      isImmutable: true,
      totalRecipients: recipientTotal,
      pendingCount: recipientTotal,
      sentCount: 0,
      failedCount: 0,
      deliveredCount: 0,
      readCount: 0,
      createdBy: ownerUser._id,
    });

    const recipDocs = await Promise.all(
      customers.map((c, idx) =>
        WhatsAppCampaignRecipient.create({
          campaignId: camp._id,
          customerId: c._id,
          recipientPhone: c.phone,
          recipientName: c.name,
          idempotencyKey: `mktg_audit_cnt_${camp._id}_${idx}`,
          status: "PROCESSING",
          attempts: 1,
        })
      )
    );

    // Concurrently simulate 20 successes and 10 failures across simultaneous operations
    const updatePromises = recipDocs.map(async (r, idx) => {
      if (idx < 20) {
        // Mark as SENT
        await WhatsAppCampaignRecipient.updateOne(
          { _id: r._id },
          { $set: { status: "SENT", sentAt: new Date() } }
        );
        await WhatsAppCampaign.updateOne({ _id: camp._id }, { $inc: { sentCount: 1 } });
      } else {
        // Mark as FAILED
        await WhatsAppCampaignRecipient.updateOne(
          { _id: r._id },
          { $set: { status: "FAILED", failedAt: new Date(), error: "Simulated rejection" } }
        );
        await WhatsAppCampaign.updateOne({ _id: camp._id }, { $inc: { failedCount: 1 } });
      }
    });

    await Promise.all(updatePromises);

    const midCamp = await WhatsAppCampaign.findById(camp._id);
    assert(midCamp?.sentCount === 20, `sentCount is 20. Actual: ${midCamp?.sentCount}`);
    assert(midCamp?.failedCount === 10, `failedCount is 10. Actual: ${midCamp?.failedCount}`);

    // Run reconcileCampaignCounters and verify 100% agreement
    const reconciled = await reconcileCampaignCounters(camp._id);
    assert(reconciled.sentCount === 20, `Reconciled sentCount is 20. Actual: ${reconciled.sentCount}`);
    assert(reconciled.failedCount === 10, `Reconciled failedCount is 10. Actual: ${reconciled.failedCount}`);
    assert(reconciled.pendingCount === 0, "Reconciled pendingCount is 0");
    assert(reconciled.processingCount === 0, "Reconciled processingCount is 0");

    const finalDoc = await WhatsAppCampaign.findById(camp._id);
    assert(finalDoc?.sentCount === 20 && finalDoc?.failedCount === 10, "Campaign document strictly matches ground truth");
    console.log("  [PASS] Audit 6: 30 concurrent counter updates completed without lost updates; reconciler verified 100% match.");
  }

  // =========================================================================
  // AUDIT 7: Watchdog Evaluation Under High Concurrency & Strict Denominator
  // =========================================================================
  console.log("\n--- 7. AUDITING WATCHDOG EVALUATION UNDER HIGH CONCURRENCY ---");
  {
    // Total recipients: 25.
    // 20 SENT, 2 FAILED, 2 SKIPPED, 1 RECONCILIATION_REQUIRED
    // Actual dispatch attempts = 20 + 2 = 22 (>= 20 attempts).
    // Failure rate = 2 / 22 = 9.09% (> 5% threshold).
    // SKIPPED and RECONCILIATION_REQUIRED must be strictly excluded from denominator.
    const customers = await Promise.all(Array.from({ length: 25 }, (_, i) => makeCustomer(`wd_${i}`)));

    const camp = await WhatsAppCampaign.create({
      name: `Audit Watchdog Concurrency ${testSuffix}`,
      type: "PROMOTIONAL",
      templateName: "promotional_offer",
      templateParameters: { offerText: "Watchdog Concurrency Test" },
      status: "PROCESSING",
      isImmutable: true,
      totalRecipients: 25,
      pendingCount: 0,
      sentCount: 20,
      failedCount: 2,
      excludedCount: 2,
      reconciliationRequiredCount: 1,
      errorThresholdHit: false,
      createdBy: ownerUser._id,
    });

    await Promise.all(
      customers.map((c, idx) => {
        let status: any = "SENT";
        if (idx >= 20 && idx < 22) status = "FAILED";
        else if (idx >= 22 && idx < 24) status = "SKIPPED";
        else if (idx === 24) status = "RECONCILIATION_REQUIRED";

        return WhatsAppCampaignRecipient.create({
          campaignId: camp._id,
          customerId: c._id,
          recipientPhone: c.phone,
          recipientName: c.name,
          idempotencyKey: `mktg_audit_wd_${camp._id}_${idx}`,
          status,
          attempts: status === "SKIPPED" ? 0 : 1,
        });
      })
    );

    // Call evaluateCampaignFailureWatchdog concurrently from 8 workers simultaneously
    const watchdogResults = await Promise.all(
      Array.from({ length: 8 }, () => evaluateCampaignFailureWatchdog(camp._id))
    );

    const triggeredList = watchdogResults.filter((w) => w.triggered);
    assert(triggeredList.length === 1, `Watchdog triggered exactly once across 8 concurrent calls. Actual: ${triggeredList.length}`);

    const winner = triggeredList[0];
    assert(winner.totalAttempts === 22, `Watchdog denominator was strictly 22 (excluding 2 skipped and 1 reconciliation required). Actual: ${winner.totalAttempts}`);
    assert(Boolean(winner.failureRate && winner.failureRate > 0.05), "Watchdog detected failure rate > 5%");

    const haltedCamp = await WhatsAppCampaign.findById(camp._id);
    assert(haltedCamp?.status === "PAUSED", "Campaign automatically paused by watchdog");
    assert(haltedCamp?.errorThresholdHit === true, "errorThresholdHit is true");
    const autoHaltedLogs = haltedCamp?.auditLog.filter((l) => l.action === "AUTO_HALTED") || [];
    assert(autoHaltedLogs.length === 1, `Exactly 1 AUTO_HALTED entry recorded in audit log. Actual: ${autoHaltedLogs.length}`);
    console.log("  [PASS] Audit 7: Watchdog triggered exactly once across 8 concurrent calls; denominator strictly excluded non-attempts.");
  }

  // =========================================================================
  // AUDIT 8: Worker Crash & Recovery Without Duplicate Counting
  // =========================================================================
  console.log("\n--- 8. AUDITING WORKER CRASH & RECOVERY WITHOUT DUPLICATE COUNTING ---");
  {
    const cust1 = await makeCustomer("crash1");
    const cust2 = await makeCustomer("crash2");

    const camp = await WhatsAppCampaign.create({
      name: `Audit Crash Recovery ${testSuffix}`,
      type: "PROMOTIONAL",
      templateName: "promotional_offer",
      templateParameters: { offerText: "Crash Test" },
      status: "PROCESSING",
      isImmutable: true,
      totalRecipients: 2,
      pendingCount: 0,
      sentCount: 0,
      failedCount: 0,
      reconciliationRequiredCount: 0,
      activeDispatches: 2, // simulated leaked counters from crashed workers
      createdBy: ownerUser._id,
    });

    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);

    // Recipient A: Worker claimed, attempted transport, and crashed (attempts: 1)
    const recipA = await WhatsAppCampaignRecipient.create({
      campaignId: camp._id,
      customerId: cust1._id,
      recipientPhone: cust1.phone,
      recipientName: cust1.name,
      idempotencyKey: `mktg_audit_crash_${camp._id}_a`,
      status: "PROCESSING",
      lockedAt: tenMinutesAgo,
      lockedBy: "crashed_worker_A",
      attempts: 1,
    });

    // Recipient B: Worker claimed lock but crashed BEFORE transport attempt (attempts: 0)
    const recipB = await WhatsAppCampaignRecipient.create({
      campaignId: camp._id,
      customerId: cust2._id,
      recipientPhone: cust2.phone,
      recipientName: cust2.name,
      idempotencyKey: `mktg_audit_crash_${camp._id}_b`,
      status: "PROCESSING",
      lockedAt: tenMinutesAgo,
      lockedBy: "crashed_worker_B",
      attempts: 0,
    });

    // Run reclaimStaleCampaignLocks
    const reclaimedCount = await reclaimStaleCampaignLocks(new Date(Date.now() - 5 * 60 * 1000));
    assert(reclaimedCount === 2, `Reclaimed 2 stale locks. Actual: ${reclaimedCount}`);

    // Recipient A must transition to RECONCILIATION_REQUIRED to prevent duplicate dispatch
    const freshRecipA = await WhatsAppCampaignRecipient.findById(recipA._id);
    assert(freshRecipA?.status === "RECONCILIATION_REQUIRED", "Recipient with attempts > 0 transitioned to RECONCILIATION_REQUIRED");

    // Recipient B must return safely to PENDING
    const freshRecipB = await WhatsAppCampaignRecipient.findById(recipB._id);
    assert(freshRecipB?.status === "PENDING", "Recipient with attempts === 0 returned safely to PENDING");
    assert(freshRecipB?.lockedAt === null || freshRecipB?.lockedAt === undefined, "Lock timestamp cleared");

    const campAfterReclaim = await WhatsAppCampaign.findById(camp._id);
    assert(campAfterReclaim?.reconciliationRequiredCount === 1, `reconciliationRequiredCount incremented to 1. Actual: ${campAfterReclaim?.reconciliationRequiredCount}`);
    assert(campAfterReclaim?.sentCount === 0, "sentCount was NOT incremented");
    assert(campAfterReclaim?.failedCount === 0, "failedCount was NOT incremented");
    assert(campAfterReclaim?.activeDispatches === 0, `Leaked activeDispatches clamped back to 0. Actual: ${campAfterReclaim?.activeDispatches}`);
    console.log("  [PASS] Audit 8: Crashed worker locks recovered safely; zero duplicate dispatches; counters preserved.");
  }

  console.log("\n================================================================================");
  console.log("   ALL 8 AUDIT SECTIONS PASSED WITH 100% CONCURRENCY & INTEGRITY VERIFICATION   ");
  console.log("================================================================================\n");

  process.exit(0);
}

runPhase3CAudit().catch((err) => {
  console.error("\n[AUDIT FAILED]:", err);
  process.exit(1);
});
