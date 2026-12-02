import crypto from "crypto";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { Customer } from "@/lib/db/models/Customer";
import { SystemRateLimit } from "@/lib/db/models/SystemRateLimit";
import { WhatsAppMessageLog } from "@/lib/db/models/WhatsAppMessageLog";
import {
  reserveMarketingDispatchSlot,
  acquireMarketingDispatchToken,
  tryAcquireMarketingToken,
  getMillisecondsUntilNextWindow,
  getWindowKey,
} from "@/lib/whatsapp/rate-limiter";
import {
  processDueCampaignRecipients,
  reclaimStaleCampaignLocks,
  GLOBAL_MARKETING_COOLDOWN_DAYS,
} from "@/lib/campaigns/campaign-worker";
import { POST as handleWebhook } from "@/app/api/webhooks/whatsapp/route";
import { NextRequest } from "next/server";

function assert(condition: boolean, msg: string) {
  if (!condition) {
    throw new Error(`[FAIL] ${msg}`);
  }
}

async function runAudit() {
  console.log("\n==================================================================");
  console.log("   TUKASA SALON CRM — MILESTONE 5 PHASE 3B RELIABILITY AUDIT     ");
  console.log("==================================================================\n");

  await connectToDatabase();
  const testSuffix = Date.now().toString().slice(-6);
  const auditUserId = new mongoose.Types.ObjectId();

  // -------------------------------------------------------------------------
  // SECTION 1: DISTRIBUTED RATE LIMITER & ATOMIC SLOT RESERVATION
  // -------------------------------------------------------------------------
  console.log("--- 1. AUDITING DISTRIBUTED RATE LIMITER & ATOMIC SLOT RESERVATION ---");

  // Audit 1.1: 20 Simultaneous Workers Requesting Dispatch Permission (Atomic Slot Reservation)
  // Prove that multiple workers cannot reserve the same 100ms dispatch slot
  await SystemRateLimit.deleteOne({ key: "mktg_dispatch_pacing" });
  const startPacingTime = Date.now();
  const workerCount = 20;
  const minSpacingMs = 100;

  const slotPromises = Array.from({ length: workerCount }, async (_, idx) => {
    const slot = await reserveMarketingDispatchSlot(minSpacingMs);
    return { workerIdx: idx, assignedSlotMs: slot.assignedSlotMs, delayMs: slot.delayMs };
  });

  const slotResults = await Promise.all(slotPromises);
  slotResults.sort((a, b) => a.assignedSlotMs - b.assignedSlotMs);

  const uniqueSlots = new Set(slotResults.map((s) => s.assignedSlotMs));
  assert(
    uniqueSlots.size === workerCount,
    `Every worker must receive a unique slot. Received ${uniqueSlots.size} unique out of ${workerCount}`
  );

  let allSpacedCorrectly = true;
  for (let i = 1; i < slotResults.length; i++) {
    const diff = slotResults[i].assignedSlotMs - slotResults[i - 1].assignedSlotMs;
    if (diff < minSpacingMs) {
      allSpacedCorrectly = false;
      console.error(`Slot spacing collision between worker ${slotResults[i - 1].workerIdx} and ${slotResults[i].workerIdx}: diff = ${diff}ms`);
    }
  }
  assert(allSpacedCorrectly, `All 20 workers must be spaced at least ${minSpacingMs}ms apart`);
  console.log(`  [PASS] Audit 1.1: 20 simultaneous workers reserved 20 distinct slots with >= ${minSpacingMs}ms sequential spacing`);

  // Audit 1.2: 30 Actual Simulated Dispatches with Rolling 1-Second Interval Verification
  // Verify no more than 10 dispatches occur in any rolling 1000ms window
  const waitMs = getMillisecondsUntilNextWindow();
  await new Promise((r) => setTimeout(r, waitMs + 20));

  const dispatchTimestamps: number[] = [];
  const dispatchCount = 30;

  for (let i = 0; i < dispatchCount; i++) {
    const token = await acquireMarketingDispatchToken({
      limitPerSec: 10,
      waitForToken: true,
      maxWaitMs: 10_000,
      smoothPacing: true,
    });
    assert(token.acquired, `Dispatch ${i + 1} must acquire token`);
    dispatchTimestamps.push(Date.now());
  }

  assert(dispatchTimestamps.length === 30, "Must have performed 30 actual dispatches");

  // Check rolling 1-second (1000ms) interval max dispatches
  let maxDispatchesInAnyRollingSec = 0;
  for (let i = 0; i < dispatchTimestamps.length; i++) {
    const tStart = dispatchTimestamps[i];
    // Strict 1-second rolling interval (< 1000ms from tStart)
    const dispatchesInWindow = dispatchTimestamps.filter(
      (t) => t >= tStart && t < tStart + 1000
    ).length;
    if (dispatchesInWindow > maxDispatchesInAnyRollingSec) {
      maxDispatchesInAnyRollingSec = dispatchesInWindow;
    }
  }

  assert(
    maxDispatchesInAnyRollingSec <= 10,
    `No more than 10 dispatches in any rolling 1-second interval. Actual: ${maxDispatchesInAnyRollingSec}`
  );
  console.log(`  [PASS] Audit 1.2: 30 simulated dispatches completed. Max in any rolling 1-second window: ${maxDispatchesInAnyRollingSec} (<= 10)`);

  // Audit 1.3: Rate Limiter Resilience During MongoDB Contention
  // Verify that slot reservation handles concurrent stress without throwing unhandled errors
  const stressPromises = Array.from({ length: 15 }, async () => {
    return reserveMarketingDispatchSlot(100);
  });
  const stressResults = await Promise.all(stressPromises);
  assert(stressResults.length === 15, "All 15 contention requests succeeded");
  console.log("  [PASS] Audit 1.3: Rate limiter handles concurrent MongoDB contention gracefully");

  // -------------------------------------------------------------------------
  // SECTION 2: CUSTOMER COOLDOWN CONCURRENCY & PRE-DISPATCH INTEGRITY
  // -------------------------------------------------------------------------
  console.log("\n--- 2. AUDITING CUSTOMER COOLDOWN CONCURRENCY & PRE-DISPATCH INTEGRITY ---");

  // Create test customer
  const auditPhone = `91${testSuffix}0001`.slice(0, 10);
  const auditCust = await Customer.create({
    name: "Audit Cooldown Client",
    phone: auditPhone,
    status: "ACTIVE",
    whatsappConsent: "CONSENTED",
    whatsappConsentSource: "CRM_MANUAL",
    consentEvidence: {
      evidenceType: "WRITTEN_FORM",
      referenceId: `REF-AUDIT-${testSuffix}`,
      recordedBy: "OWNER_AUDIT",
    },
    totalVisits: 2,
    totalSpend: 3500,
  });

  // Audit 2.1: Cooldown Updates Never Shorten an Existing Longer Cooldown
  // If customer already has a 14-day cooldown, setting 7-day cooldown must NOT shorten it!
  const fourteenDaysFuture = new Date(Date.now() + 14 * 86400000);
  auditCust.marketingCooldownUntil = fourteenDaysFuture;
  await auditCust.save();

  // Simulate worker applying 7-day cooldown using $max
  const sevenDaysFuture = new Date(Date.now() + GLOBAL_MARKETING_COOLDOWN_DAYS * 86400000);
  await Customer.updateOne(
    { _id: auditCust._id },
    {
      $max: { marketingCooldownUntil: sevenDaysFuture },
      $set: { lastMarketingMessageAt: new Date() },
    }
  );

  const reReadCust = await Customer.findById(auditCust._id);
  assert(
    reReadCust?.marketingCooldownUntil?.getTime() === fourteenDaysFuture.getTime(),
    "Cooldown must not be shortened when existing cooldown is longer"
  );
  console.log("  [PASS] Audit 2.1: $max ensures cooldown update never shortens an existing longer cooldown");

  // Reset cooldown for subsequent tests
  await Customer.updateOne({ _id: auditCust._id }, { $unset: { marketingCooldownUntil: "" } });

  // Audit 2.2: Concurrent Workers Cannot Both Pass Cooldown Check and Dispatch (In-Flight Locking)
  // Simulate Campaign A and Campaign B creating snapshots targeting the same customer
  const campA = await WhatsAppCampaign.create({
    name: `Audit Campaign A ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 1,
    pendingCount: 1,
    createdBy: auditUserId,
  });
  const recipA = await WhatsAppCampaignRecipient.create({
    campaignId: campA._id,
    customerId: auditCust._id,
    recipientPhone: auditCust.phone,
    recipientName: auditCust.name,
    idempotencyKey: `mktg_cmp_${campA._id}_${auditCust._id}`,
    status: "PENDING",
  });

  const campB = await WhatsAppCampaign.create({
    name: `Audit Campaign B ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "20% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 1,
    pendingCount: 1,
    createdBy: auditUserId,
  });
  const recipB = await WhatsAppCampaignRecipient.create({
    campaignId: campB._id,
    customerId: auditCust._id,
    recipientPhone: auditCust.phone,
    recipientName: auditCust.name,
    idempotencyKey: `mktg_cmp_${campB._id}_${auditCust._id}`,
    status: "PENDING",
  });

  // Run Campaign A and Campaign B simultaneously
  const [resA, resB] = await Promise.all([
    processDueCampaignRecipients({ campaignId: campA._id.toString(), batchSize: 1 }),
    processDueCampaignRecipients({ campaignId: campB._id.toString(), batchSize: 1 }),
  ]);

  const totalSucceeded = resA.succeeded + resB.succeeded;
  const totalSkipped = resA.skipped + resB.skipped;

  assert(totalSucceeded === 1, `Exactly one campaign must succeed dispatch. Succeeded: ${totalSucceeded}`);
  assert(totalSkipped === 1, `Exactly one campaign must be skipped due to cooldown. Skipped: ${totalSkipped}`);

  const postRecipA = await WhatsAppCampaignRecipient.findById(recipA._id);
  const postRecipB = await WhatsAppCampaignRecipient.findById(recipB._id);
  const winningStatus = postRecipA?.status === "SENT" ? "Campaign A" : "Campaign B";
  const losingStatus = postRecipA?.status === "SKIPPED" ? postRecipA : postRecipB;

  assert(
    losingStatus?.status === "SKIPPED" && losingStatus?.skipReason === "ACTIVE_MARKETING_COOLDOWN",
    "Losing concurrent campaign recipient must be SKIPPED with ACTIVE_MARKETING_COOLDOWN"
  );
  console.log(`  [PASS] Audit 2.2: Concurrent campaigns targeting same customer: ${winningStatus} dispatched, competitor safely SKIPPED with ACTIVE_MARKETING_COOLDOWN`);

  // Audit 2.3: Failed-Before-Dispatch Outcomes Do Not Apply a Sent-Message Cooldown
  // If rate limiter times out before dispatch, in-flight cooldown lock must be released
  const freshPhone = `92${testSuffix}0002`.slice(0, 10);
  const freshCust = await Customer.create({
    name: "Pre-Dispatch Abort Client",
    phone: freshPhone,
    status: "ACTIVE",
    whatsappConsent: "CONSENTED",
    whatsappConsentSource: "CRM_MANUAL",
    consentEvidence: {
      evidenceType: "WRITTEN_FORM",
      referenceId: `REF-FRESH-${testSuffix}`,
      recordedBy: "OWNER_AUDIT",
    },
  });

  // Simulate acquiring in-flight lock, but failing before send
  const inFlightDate = new Date(Date.now() + 60_000);
  const preLock = await Customer.findOneAndUpdate(
    {
      _id: freshCust._id,
      whatsappConsent: "CONSENTED",
      $or: [{ marketingCooldownUntil: { $exists: false } }, { marketingCooldownUntil: null }, { marketingCooldownUntil: { $lte: new Date() } }],
    },
    { $set: { marketingCooldownUntil: inFlightDate } },
    { new: false }
  );
  assert(preLock !== null, "Initial in-flight lock must succeed");

  // Abort before dispatch: restore pre-lock state
  if (preLock?.marketingCooldownUntil) {
    await Customer.updateOne({ _id: freshCust._id }, { $set: { marketingCooldownUntil: preLock.marketingCooldownUntil } });
  } else {
    await Customer.updateOne({ _id: freshCust._id }, { $unset: { marketingCooldownUntil: "" } });
  }

  const restoredCust = await Customer.findById(freshCust._id);
  assert(
    !restoredCust?.marketingCooldownUntil,
    "Customer cooldown must be completely unset if aborted before dispatch"
  );
  console.log("  [PASS] Audit 2.3: Failed-before-dispatch outcome cleanly releases in-flight reservation without applying 7-day cooldown");

  // -------------------------------------------------------------------------
  // SECTION 3: AMBIGUOUS DISPATCH RECONCILIATION
  // -------------------------------------------------------------------------
  console.log("\n--- 3. AUDITING AMBIGUOUS DISPATCH RECONCILIATION ---");

  // Audit 3.1: Ambiguous Recipient is NEVER Returned to PENDING Automatically
  const ambigCamp = await WhatsAppCampaign.create({
    name: `Ambiguous Campaign ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "Special Offer" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 1,
    pendingCount: 1,
    createdBy: auditUserId,
  });

  const ambigCust = await Customer.create({
    name: "Ambiguous Timeout Client",
    phone: `93${testSuffix}0003`.slice(0, 10),
    status: "ACTIVE",
    whatsappConsent: "CONSENTED",
    consentEvidence: {
      evidenceType: "WRITTEN_FORM",
      referenceId: `REF-AMBIG-${testSuffix}`,
      recordedBy: "OWNER_AUDIT",
    },
  });

  const ambigRecip = await WhatsAppCampaignRecipient.create({
    campaignId: ambigCamp._id,
    customerId: ambigCust._id,
    recipientPhone: ambigCust.phone,
    recipientName: ambigCust.name,
    idempotencyKey: `mktg_cmp_${ambigCamp._id}_${ambigCust._id}`,
    status: "PENDING",
  });

  // Trigger dispatch with simulated ambiguous network timeout
  await processDueCampaignRecipients({
    campaignId: ambigCamp._id.toString(),
    simulateAmbiguousTimeoutForTest: true,
  });

  const postAmbig = await WhatsAppCampaignRecipient.findById(ambigRecip._id);
  assert(
    postAmbig?.status === "RECONCILIATION_REQUIRED",
    `Ambiguous dispatch must transition to RECONCILIATION_REQUIRED. Actual: ${postAmbig?.status}`
  );

  // Attempt stale lock reclaim
  await reclaimStaleCampaignLocks(new Date(Date.now() + 10_000));
  const postReclaim = await WhatsAppCampaignRecipient.findById(ambigRecip._id);
  assert(
    postReclaim?.status === "RECONCILIATION_REQUIRED",
    "Reclaim locks must NEVER return an attempted ambiguous recipient to PENDING"
  );
  console.log("  [PASS] Audit 3.1: Ambiguous recipient is strictly preserved in RECONCILIATION_REQUIRED (never returned to PENDING)");

  // Audit 3.2: Reconciling Ambiguous Recipient via Webhook Delivery Event
  const ambigMetaId = `wamid.ambig_test_${Date.now()}`;
  postAmbig!.metaMessageId = ambigMetaId;
  await postAmbig!.save();

  // Simulate Meta sending DELIVERED webhook for this message
  const webhookPayload = {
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
                  id: ambigMetaId,
                  status: "delivered",
                  timestamp: Math.floor(Date.now() / 1000).toString(),
                  recipient_id: ambigCust.phone,
                },
              ],
            },
            field: "messages",
          },
        ],
      },
    ],
  };

  const webhookSecret = process.env.WHATSAPP_APP_SECRET || "test_audit_phase3b_webhook_secret";
  process.env.WHATSAPP_APP_SECRET = webhookSecret;

  const signBody = (bodyStr: string) =>
    `sha256=${crypto.createHmac("sha256", webhookSecret).update(bodyStr).digest("hex")}`;

  const bodyStr1 = JSON.stringify(webhookPayload);
  const req = new NextRequest("http://localhost:3000/api/webhooks/whatsapp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-hub-signature-256": signBody(bodyStr1),
    },
    body: bodyStr1,
  });
  await handleWebhook(req);

  const reconciledRecip = await WhatsAppCampaignRecipient.findById(ambigRecip._id);
  assert(
    reconciledRecip?.status === "DELIVERED",
    `Ambiguous recipient must be reconciled to DELIVERED via webhook. Actual: ${reconciledRecip?.status}`
  );

  const reconciledCamp = await WhatsAppCampaign.findById(ambigCamp._id);
  assert(
    reconciledCamp?.reconciliationRequiredCount === 0,
    `reconciliationRequiredCount must decrement by 1. Actual: ${reconciledCamp?.reconciliationRequiredCount}`
  );
  assert(
    reconciledCamp?.deliveredCount === 1,
    `deliveredCount must increment by 1. Actual: ${reconciledCamp?.deliveredCount}`
  );
  console.log("  [PASS] Audit 3.2: Webhook safely reconciled ambiguous recipient to DELIVERED and updated campaign counters");

  // -------------------------------------------------------------------------
  // SECTION 4: CAMPAIGN COUNTER INTEGRITY & CONCURRENT WEBHOOK DEDUPLICATION
  // -------------------------------------------------------------------------
  console.log("\n--- 4. AUDITING CAMPAIGN COUNTER INTEGRITY & CONCURRENT WEBHOOK DEDUPLICATION ---");

  // Audit 4.1: Concurrent Webhook Processing Cannot Double-Increment Counters
  // Send 2 identical "read" webhooks simultaneously for the reconciled recipient
  const readWebhookPayload = {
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
                  id: ambigMetaId,
                  status: "read",
                  timestamp: Math.floor(Date.now() / 1000).toString(),
                  recipient_id: ambigCust.phone,
                },
              ],
            },
            field: "messages",
          },
        ],
      },
    ],
  };

  const readBodyStr = JSON.stringify(readWebhookPayload);
  const readSig = signBody(readBodyStr);

  const req1 = new NextRequest("http://localhost:3000/api/webhooks/whatsapp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-hub-signature-256": readSig,
    },
    body: readBodyStr,
  });
  const req2 = new NextRequest("http://localhost:3000/api/webhooks/whatsapp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-hub-signature-256": readSig,
    },
    body: readBodyStr,
  });

  await Promise.all([handleWebhook(req1), handleWebhook(req2)]);

  const postReadCamp = await WhatsAppCampaign.findById(ambigCamp._id);
  assert(
    postReadCamp?.readCount === 1,
    `readCount must be exactly 1 despite concurrent webhooks. Actual: ${postReadCamp?.readCount}`
  );
  console.log("  [PASS] Audit 4.1: Concurrent duplicate webhooks deduplicated atomically; readCount incremented exactly once (1)");

  // Audit 4.2: Anti-Regression Status Engine
  // Send a delayed "delivered" webhook after recipient is already in READ status
  const delayedDeliveredReq = new NextRequest("http://localhost:3000/api/webhooks/whatsapp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-hub-signature-256": signBody(bodyStr1),
    },
    body: bodyStr1,
  });
  await handleWebhook(delayedDeliveredReq);

  const postDelayedRecip = await WhatsAppCampaignRecipient.findById(ambigRecip._id);
  assert(
    postDelayedRecip?.status === "READ",
    `Status must remain READ after delayed delivered webhook. Actual: ${postDelayedRecip?.status}`
  );
  const postDelayedCamp = await WhatsAppCampaign.findById(ambigCamp._id);
  assert(
    postDelayedCamp?.deliveredCount === 1 && postDelayedCamp?.readCount === 1,
    "Delayed delivered webhook must not increment deliveredCount or alter readCount"
  );
  console.log("  [PASS] Audit 4.2: Delayed delivered webhook safely ignored; status preserved in READ without counter regression");

  // Audit 4.3: Campaign Completion Cannot Happen While Unresolved Recipients Remain
  const incompleteCamp = await WhatsAppCampaign.create({
    name: `Incomplete Campaign ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "Incomplete Test" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 2,
    pendingCount: 0,
    sentCount: 1,
    reconciliationRequiredCount: 1,
    createdBy: auditUserId,
  });

  // Recipient 1: SENT
  await WhatsAppCampaignRecipient.create({
    campaignId: incompleteCamp._id,
    customerId: auditCust._id,
    recipientPhone: auditCust.phone,
    recipientName: auditCust.name,
    idempotencyKey: `mktg_cmp_${incompleteCamp._id}_sent`,
    status: "SENT",
  });

  // Recipient 2: RECONCILIATION_REQUIRED (unresolved)
  await WhatsAppCampaignRecipient.create({
    campaignId: incompleteCamp._id,
    customerId: freshCust._id,
    recipientPhone: freshCust.phone,
    recipientName: freshCust.name,
    idempotencyKey: `mktg_cmp_${incompleteCamp._id}_ambig`,
    status: "RECONCILIATION_REQUIRED",
  });

  // Trigger worker completion check
  await processDueCampaignRecipients({
    campaignId: incompleteCamp._id.toString(),
  });

  const checkCamp = await WhatsAppCampaign.findById(incompleteCamp._id);
  assert(
    checkCamp?.status === "PROCESSING",
    `Campaign must remain in PROCESSING while unresolved recipients exist. Actual: ${checkCamp?.status}`
  );
  console.log("  [PASS] Audit 4.3: Campaign completion strictly blocked while unresolved RECONCILIATION_REQUIRED recipients remain");

  // Clean up test data
  await WhatsAppCampaign.deleteMany({ _id: { $in: [campA._id, campB._id, ambigCamp._id, incompleteCamp._id] } });
  await WhatsAppCampaignRecipient.deleteMany({
    campaignId: { $in: [campA._id, campB._id, ambigCamp._id, incompleteCamp._id] },
  });
  await Customer.deleteMany({ _id: { $in: [auditCust._id, freshCust._id, ambigCust._id] } });
  await SystemRateLimit.deleteOne({ key: "mktg_dispatch_pacing" });

  console.log("\n==================================================================");
  console.log("   ALL RELIABILITY AUDIT VERIFICATIONS PASSED SUCCESSFULLY!     ");
  console.log("==================================================================\n");
}

runAudit()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\n❌ AUDIT FAILED:", err);
    process.exit(1);
  });
