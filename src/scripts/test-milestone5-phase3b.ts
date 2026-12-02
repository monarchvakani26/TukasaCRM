/**
 * Tukasa Salon CRM — Milestone 5 Phase 3B Test Suite
 *
 * Verifies all 18 mandatory requirements:
 * 1. Single worker dispatch.
 * 2. Multiple workers competing for the same recipient (atomic claiming).
 * 3. Two campaigns targeting the same customer (cooldown isolation).
 * 4. Global 10-per-second enforcement.
 * 5. Rate limiter boundary behavior.
 * 6. STOP received after snapshot creation.
 * 7. Consent changed after snapshot creation.
 * 8. Customer archived after snapshot creation.
 * 9. Customer cooldown changed after snapshot creation.
 * 10. Campaign paused during processing.
 * 11. Campaign cancelled during processing.
 * 12. Worker crash before API dispatch (stale lock recovery to PENDING).
 * 13. Worker crash after possible Meta acceptance (stale lock to RECONCILIATION_REQUIRED).
 * 14. No blind retry after ambiguous outcome.
 * 15. Duplicate webhook delivery.
 * 16. Delayed webhook status regression prevention.
 * 17. Exactly-once campaign counter updates.
 * 18. No duplicate WhatsAppMessageLog records.
 */

process.env.ALLOW_TEST_AUTH = "true";

import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { User } from "@/lib/db/models/User";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { WhatsAppMessageLog } from "@/lib/db/models/WhatsAppMessageLog";
import { createCampaignDraft, prepareCampaignSnapshot } from "@/lib/campaigns/campaign-service";
import {
  processDueCampaignRecipients,
  reclaimStaleCampaignLocks,
  GLOBAL_MARKETING_COOLDOWN_DAYS,
} from "@/lib/campaigns/campaign-worker";
import {
  tryAcquireMarketingToken,
  acquireMarketingDispatchToken,
  getMillisecondsUntilNextWindow,
  DEFAULT_MARKETING_RATE_LIMIT_PER_SEC,
} from "@/lib/whatsapp/rate-limiter";
import { createHmac } from "crypto";

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`  ✗ FAIL: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  console.log(`  ✓ PASS: ${message}`);
}

async function runPhase3BTests() {
  console.log("\n=======================================================");
  console.log(" Tukasa Salon CRM — Milestone 5 Phase 3B Test Suite");
  console.log("=======================================================\n");

  await connectToDatabase();

  await Customer.init();
  await WhatsAppCampaign.init();
  await WhatsAppCampaignRecipient.init();

  const testSuffix = Date.now().toString().slice(-6);
  const makePhone = (prefix: string) => `${prefix}${testSuffix}`.slice(0, 10);

  // Seed Owner
  let ownerUser = await User.findOne({ role: "OWNER" });
  if (!ownerUser) {
    ownerUser = await User.create({
      name: "Salon Owner M5P3B",
      email: `owner_${testSuffix}@tukasa.test`,
      passwordHash: "HashedPassword123",
      role: "OWNER",
    });
  }

  (global as any).__TEST_AUTH_USER__ = {
    userId: ownerUser._id.toString(),
    role: "OWNER",
    email: ownerUser.email,
  };

  // Helper to create test customer
  async function makeCustomer(overrides: Partial<any> = {}) {
    const p = makePhone(`7${Math.floor(Math.random() * 900 + 100)}`);
    return Customer.create({
      name: `Test Client ${testSuffix}`,
      phone: p,
      whatsappConsent: "CONSENTED",
      whatsappConsentSource: "CRM_MANUAL",
      consentEvidence: { evidenceType: "WRITTEN_FORM", referenceId: `REF-${testSuffix}`, recordedBy: ownerUser?._id },
      totalVisits: 2,
      ...overrides,
    });
  }

  // --------------------------------------------------------------------------
  // TEST 1: Single Worker Dispatch
  // --------------------------------------------------------------------------
  console.log("--- 1. Testing Single Worker Dispatch ---");

  const cust1 = await makeCustomer({ tags: [`single_${testSuffix}`] });
  const camp1 = await createCampaignDraft({
    name: `Single Worker Test ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: {
      offerTitle: "Test Offer",
      discountText: "10% Off",
      validityDate: "Tomorrow",
    },
    audienceFilter: {
      tags: [`single_${testSuffix}`],
    },
    createdBy: ownerUser._id.toString(),
  });

  await prepareCampaignSnapshot(camp1.campaign._id.toString(), ownerUser._id.toString());

  const workerRes1 = await processDueCampaignRecipients({
    campaignId: camp1.campaign._id.toString(),
    batchSize: 5,
  });

  assert(workerRes1.succeeded >= 1, "Single worker dispatch succeeded for candidate recipient");

  const recipient1 = await WhatsAppCampaignRecipient.findOne({
    campaignId: camp1.campaign._id,
    customerId: cust1._id,
  });
  assert(recipient1?.status === "SENT", "Recipient status transitioned to SENT");
  assert(!!recipient1?.metaMessageId, "Recipient has recorded metaMessageId");

  const updatedCust1 = await Customer.findById(cust1._id);
  assert(
    Boolean(
      updatedCust1?.marketingCooldownUntil &&
        updatedCust1.marketingCooldownUntil.getTime() > Date.now()
    ),
    "Customer marketing cooldown set to 7 days in future upon successful dispatch"
  );

  // --------------------------------------------------------------------------
  // TEST 2: Multiple Workers Competing For Recipients (Atomic Claiming)
  // --------------------------------------------------------------------------
  console.log("\n--- 2. Testing Multiple Workers Competing (Atomic Claiming) ---");

  // Create campaign with 6 recipients
  const tag2 = `TagMulti_${testSuffix}`;
  for (let i = 0; i < 6; i++) {
    await makeCustomer({ tags: [tag2] });
  }

  const camp2 = await createCampaignDraft({
    name: `Multi Worker Campaign ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: {
      offerTitle: "Rush Offer",
      discountText: "15% Off",
      validityDate: "This Week",
    },
    audienceFilter: { tags: [tag2] },
    createdBy: ownerUser._id.toString(),
  });

  await prepareCampaignSnapshot(camp2.campaign._id.toString(), ownerUser._id.toString());

  // Launch 3 concurrent workers simultaneously
  const [wA, wB, wC] = await Promise.all([
    processDueCampaignRecipients({ workerId: "Worker_A", campaignId: camp2.campaign._id.toString(), batchSize: 3 }),
    processDueCampaignRecipients({ workerId: "Worker_B", campaignId: camp2.campaign._id.toString(), batchSize: 3 }),
    processDueCampaignRecipients({ workerId: "Worker_C", campaignId: camp2.campaign._id.toString(), batchSize: 3 }),
  ]);

  const totalProcessedMulti = wA.processed + wB.processed + wC.processed;
  assert(totalProcessedMulti === 6, `All 6 recipients claimed across workers without collision (Processed: ${totalProcessedMulti})`);

  const distinctRecipients = await WhatsAppCampaignRecipient.find({ campaignId: camp2.campaign._id });
  const doubleDispatched = distinctRecipients.filter((r) => r.attempts > 1);
  assert(doubleDispatched.length === 0, "Zero recipients suffered double-attempts across concurrent workers");

  // --------------------------------------------------------------------------
  // TEST 3: Two Campaigns Targeting Same Customer (Cooldown Isolation)
  // --------------------------------------------------------------------------
  console.log("\n--- 3. Testing Two Campaigns Targeting Same Customer (Cooldown Isolation) ---");

  const sharedTag = `SharedTag_${testSuffix}`;
  const sharedCustomer = await makeCustomer({ tags: [sharedTag] });

  // Campaign Alpha
  const campAlpha = await createCampaignDraft({
    name: `Alpha Campaign ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: { offerTitle: "Alpha", discountText: "10%", validityDate: "Today" },
    audienceFilter: { tags: [sharedTag] },
    createdBy: ownerUser._id.toString(),
  });
  await prepareCampaignSnapshot(campAlpha.campaign._id.toString(), ownerUser._id.toString());

  // Campaign Beta
  const campBeta = await createCampaignDraft({
    name: `Beta Campaign ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: { offerTitle: "Beta", discountText: "20%", validityDate: "Today" },
    audienceFilter: { tags: [sharedTag] },
    createdBy: ownerUser._id.toString(),
  });
  await prepareCampaignSnapshot(campBeta.campaign._id.toString(), ownerUser._id.toString());

  // Dispatch Campaign Alpha
  const alphaRes = await processDueCampaignRecipients({
    campaignId: campAlpha.campaign._id.toString(),
  });
  assert(alphaRes.succeeded === 1, "Campaign Alpha successfully sent promotional message");

  // Dispatch Campaign Beta immediately
  const betaRes = await processDueCampaignRecipients({
    campaignId: campBeta.campaign._id.toString(),
  });
  assert(betaRes.succeeded === 0, "Campaign Beta dispatch refused to send to customer on active cooldown");
  assert(betaRes.skipped === 1, "Campaign Beta recipient safely marked SKIPPED");

  const betaRecip = await WhatsAppCampaignRecipient.findOne({
    campaignId: campBeta.campaign._id,
    customerId: sharedCustomer._id,
  });
  assert(
    betaRecip?.status === "SKIPPED" && betaRecip?.skipReason === "ACTIVE_MARKETING_COOLDOWN",
    "Pre-dispatch check detected active 7-day cooldown and skipped recipient with ACTIVE_MARKETING_COOLDOWN"
  );

  // --------------------------------------------------------------------------
  // TEST 4 & 5: Global Rate Limiting & Boundary Behavior
  // --------------------------------------------------------------------------
  console.log("\n--- 4 & 5. Testing Global Rate Limiting & Boundary Behavior ---");

  // Wait for a fresh 1-second rate limit window to test isolated 15-request burst
  const waitMs = getMillisecondsUntilNextWindow();
  await new Promise((resolve) => setTimeout(resolve, waitMs + 20));

  const tokenPromises = Array.from({ length: 15 }, () => tryAcquireMarketingToken(10));
  const tokenResults = await Promise.all(tokenPromises);

  const acquiredCount = tokenResults.filter((t) => t.acquired).length;
  const rejectedCount = tokenResults.filter((t) => !t.acquired).length;

  assert(acquiredCount === 10, `Rate limiter strictly capped tokens to 10 in window (Actual: ${acquiredCount})`);
  assert(rejectedCount === 5, `Rate limiter rejected 5 excess requests (Actual: ${rejectedCount})`);

  // Distributed Pacing check
  const pacingToken = await acquireMarketingDispatchToken({ limitPerSec: 10, waitForToken: true, smoothPacing: true });
  assert(pacingToken.acquired === true, "acquireMarketingDispatchToken safely acquires token with smooth pacing");

  // --------------------------------------------------------------------------
  // TEST 6: STOP Received After Snapshot Creation
  // --------------------------------------------------------------------------
  console.log("\n--- 6. Testing STOP Received After Snapshot Creation ---");

  const stopTag = `StopTag_${testSuffix}`;
  const stopCustomer = await makeCustomer({ tags: [stopTag] });

  const stopCamp = await createCampaignDraft({
    name: `Stop Test Campaign ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: { offerTitle: "O", discountText: "D", validityDate: "V" },
    audienceFilter: { tags: [stopTag] },
    createdBy: ownerUser._id.toString(),
  });
  await prepareCampaignSnapshot(stopCamp.campaign._id.toString(), ownerUser._id.toString());

  // Customer opts out before worker dispatches
  stopCustomer.whatsappConsent = "OPTED_OUT";
  await stopCustomer.save();

  const stopWorkerRes = await processDueCampaignRecipients({
    campaignId: stopCamp.campaign._id.toString(),
  });

  const stopRecip = await WhatsAppCampaignRecipient.findOne({
    campaignId: stopCamp.campaign._id,
    customerId: stopCustomer._id,
  });
  assert(stopRecip?.status === "SKIPPED", "Recipient marked SKIPPED after customer replied STOP");
  assert(stopRecip?.skipReason === "CUSTOMER_OPTED_OUT", "Skip reason explicitly records CUSTOMER_OPTED_OUT");
  assert(stopWorkerRes.succeeded === 0, "Zero WhatsApp messages dispatched to opted out customer");

  // --------------------------------------------------------------------------
  // TEST 7: Consent Revoked / PENDING After Snapshot Creation
  // --------------------------------------------------------------------------
  console.log("\n--- 7. Testing Consent Changed to PENDING After Snapshot Creation ---");

  const pendTag = `PendTag_${testSuffix}`;
  const pendCustomer = await makeCustomer({ tags: [pendTag] });

  const pendCamp = await createCampaignDraft({
    name: `Pend Test Campaign ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: { offerTitle: "O", discountText: "D", validityDate: "V" },
    audienceFilter: { tags: [pendTag] },
    createdBy: ownerUser._id.toString(),
  });
  await prepareCampaignSnapshot(pendCamp.campaign._id.toString(), ownerUser._id.toString());

  // Consent reset to PENDING
  pendCustomer.whatsappConsent = "PENDING";
  await pendCustomer.save();

  await processDueCampaignRecipients({ campaignId: pendCamp.campaign._id.toString() });

  const pendRecip = await WhatsAppCampaignRecipient.findOne({
    campaignId: pendCamp.campaign._id,
    customerId: pendCustomer._id,
  });
  assert(pendRecip?.status === "SKIPPED" && pendRecip?.skipReason === "CONSENT_NOT_GRANTED", "PENDING customer skipped before dispatch");

  // --------------------------------------------------------------------------
  // TEST 8: Customer Archived After Snapshot Creation
  // --------------------------------------------------------------------------
  console.log("\n--- 8. Testing Customer Archived After Snapshot Creation ---");

  const archTag = `ArchTag_${testSuffix}`;
  const archCustomer = await makeCustomer({ tags: [archTag] });

  const archCamp = await createCampaignDraft({
    name: `Arch Test Campaign ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: { offerTitle: "O", discountText: "D", validityDate: "V" },
    audienceFilter: { tags: [archTag] },
    createdBy: ownerUser._id.toString(),
  });
  await prepareCampaignSnapshot(archCamp.campaign._id.toString(), ownerUser._id.toString());

  archCustomer.status = "BLOCKED";
  await archCustomer.save();

  await processDueCampaignRecipients({ campaignId: archCamp.campaign._id.toString() });

  const archRecip = await WhatsAppCampaignRecipient.findOne({
    campaignId: archCamp.campaign._id,
    customerId: archCustomer._id,
  });
  assert(archRecip?.status === "SKIPPED" && archRecip?.skipReason === "CUSTOMER_BLOCKED", "Blocked customer skipped before dispatch");

  // --------------------------------------------------------------------------
  // TEST 9: Customer Cooldown Changed After Snapshot Creation
  // --------------------------------------------------------------------------
  console.log("\n--- 9. Testing Customer Cooldown Changed After Snapshot Creation ---");

  const coolTag = `CoolTag_${testSuffix}`;
  const coolCustomer = await makeCustomer({ tags: [coolTag] });

  const coolCamp = await createCampaignDraft({
    name: `Cool Test Campaign ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: { offerTitle: "O", discountText: "D", validityDate: "V" },
    audienceFilter: { tags: [coolTag] },
    createdBy: ownerUser._id.toString(),
  });
  await prepareCampaignSnapshot(coolCamp.campaign._id.toString(), ownerUser._id.toString());

  // Interim marketing touch
  coolCustomer.marketingCooldownUntil = new Date(Date.now() + 3 * 86400000);
  await coolCustomer.save();

  await processDueCampaignRecipients({ campaignId: coolCamp.campaign._id.toString() });

  const coolRecip = await WhatsAppCampaignRecipient.findOne({
    campaignId: coolCamp.campaign._id,
    customerId: coolCustomer._id,
  });
  assert(coolRecip?.status === "SKIPPED" && coolRecip?.skipReason === "ACTIVE_MARKETING_COOLDOWN", "Interim cooldown skipped before dispatch");

  // --------------------------------------------------------------------------
  // TEST 10 & 11: Campaign Paused and Cancelled During Processing
  // --------------------------------------------------------------------------
  console.log("\n--- 10 & 11. Testing Campaign Paused and Cancelled During Processing ---");

  const pauseTag = `PauseTag_${testSuffix}`;
  await makeCustomer({ tags: [pauseTag] });

  const pauseCamp = await createCampaignDraft({
    name: `Pause Campaign ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: { offerTitle: "O", discountText: "D", validityDate: "V" },
    audienceFilter: { tags: [pauseTag] },
    createdBy: ownerUser._id.toString(),
  });
  await prepareCampaignSnapshot(pauseCamp.campaign._id.toString(), ownerUser._id.toString());

  // Owner pauses campaign
  pauseCamp.campaign.status = "PAUSED";
  await pauseCamp.campaign.save();

  const pauseRes = await processDueCampaignRecipients({ campaignId: pauseCamp.campaign._id.toString() });
  assert(pauseRes.processed === 0, "Worker ignores PAUSED campaign");

  // Cancelled campaign
  pauseCamp.campaign.status = "CANCELLED";
  await pauseCamp.campaign.save();

  const cancelRes = await processDueCampaignRecipients({ campaignId: pauseCamp.campaign._id.toString() });
  assert(cancelRes.processed === 0, "Worker ignores CANCELLED campaign");

  // --------------------------------------------------------------------------
  // TEST 12 & 13: Worker Crash Recovery (Stale Lock Handling)
  // --------------------------------------------------------------------------
  console.log("\n--- 12 & 13. Testing Worker Crash Recovery (Stale Locks) ---");

  const crashTag = `CrashTag_${testSuffix}`;
  const cBefore = await makeCustomer({ tags: [crashTag] });
  const cAfter = await makeCustomer({ tags: [crashTag] });

  const crashCamp = await createCampaignDraft({
    name: `Crash Campaign ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: { offerTitle: "O", discountText: "D", validityDate: "V" },
    audienceFilter: { tags: [crashTag] },
    createdBy: ownerUser._id.toString(),
  });
  await prepareCampaignSnapshot(crashCamp.campaign._id.toString(), ownerUser._id.toString());

  const recBefore = await WhatsAppCampaignRecipient.findOne({ campaignId: crashCamp.campaign._id, customerId: cBefore._id });
  const recAfter = await WhatsAppCampaignRecipient.findOne({ campaignId: crashCamp.campaign._id, customerId: cAfter._id });

  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);

  // Scenario 12: Worker crashed BEFORE attempting dispatch (attempts === 0)
  recBefore!.status = "PROCESSING";
  recBefore!.lockedAt = tenMinutesAgo;
  recBefore!.lockedBy = "CrashedWorker_1";
  recBefore!.attempts = 0;
  await recBefore!.save();

  // Scenario 13: Worker crashed AFTER attempting dispatch (attempts === 1)
  recAfter!.status = "PROCESSING";
  recAfter!.lockedAt = tenMinutesAgo;
  recAfter!.lockedBy = "CrashedWorker_2";
  recAfter!.attempts = 1;
  await recAfter!.save();

  // Run stale lock reclamation
  const reclaimed = await reclaimStaleCampaignLocks(new Date(Date.now() - 5 * 60 * 1000));
  assert(reclaimed === 2, "Reclaimed exactly 2 stale locks");

  const refreshedBefore = await WhatsAppCampaignRecipient.findById(recBefore!._id);
  const refreshedAfter = await WhatsAppCampaignRecipient.findById(recAfter!._id);

  assert(refreshedBefore?.status === "PENDING", "Crash before dispatch safely restored to PENDING");
  assert(refreshedAfter?.status === "RECONCILIATION_REQUIRED", "Crash after attempt moved to RECONCILIATION_REQUIRED (NEVER reset to PENDING)");

  // --------------------------------------------------------------------------
  // TEST 14: No Blind Retry After Ambiguous Outcome
  // --------------------------------------------------------------------------
  console.log("\n--- 14. Testing No Blind Retry After Ambiguous Outcome ---");

  const ambigTag = `AmbigTag_${testSuffix}`;
  await makeCustomer({ tags: [ambigTag] });

  const ambigCamp = await createCampaignDraft({
    name: `Ambig Campaign ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: { offerTitle: "O", discountText: "D", validityDate: "V" },
    audienceFilter: { tags: [ambigTag] },
    createdBy: ownerUser._id.toString(),
  });
  await prepareCampaignSnapshot(ambigCamp.campaign._id.toString(), ownerUser._id.toString());

  // Simulate ambiguous network timeout during dispatch
  const ambigRes = await processDueCampaignRecipients({
    campaignId: ambigCamp.campaign._id.toString(),
    simulateAmbiguousTimeoutForTest: true,
  });

  assert(ambigRes.reconciliationRequired === 1, "Simulated ambiguous timeout recorded as RECONCILIATION_REQUIRED");

  const ambigCampDoc = await WhatsAppCampaign.findById(ambigCamp.campaign._id);
  assert(ambigCampDoc?.reconciliationRequiredCount === 1, "Campaign records reconciliationRequiredCount = 1");

  // Subsequent worker execution must NOT blindly retry
  const nextWorkerRes = await processDueCampaignRecipients({
    campaignId: ambigCamp.campaign._id.toString(),
  });
  assert(nextWorkerRes.processed === 0, "Subsequent worker execution strictly ignores RECONCILIATION_REQUIRED recipient (Zero blind retry)");

  // --------------------------------------------------------------------------
  // TEST 15 & 16: Webhook Delivery, Deduplication & Anti-Regression
  // --------------------------------------------------------------------------
  console.log("\n--- 15 & 16. Testing Webhooks, Deduplication & Anti-Regression ---");

  const hookTag = `HookTag_${testSuffix}`;
  const hookCust = await makeCustomer({ tags: [hookTag] });

  const hookCamp = await createCampaignDraft({
    name: `Webhook Campaign ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: { offerTitle: "O", discountText: "D", validityDate: "V" },
    audienceFilter: { tags: [hookTag] },
    createdBy: ownerUser._id.toString(),
  });
  await prepareCampaignSnapshot(hookCamp.campaign._id.toString(), ownerUser._id.toString());

  await processDueCampaignRecipients({ campaignId: hookCamp.campaign._id.toString() });

  const sentRecip = await WhatsAppCampaignRecipient.findOne({ campaignId: hookCamp.campaign._id, customerId: hookCust._id });
  const metaMsgId = sentRecip?.metaMessageId;
  assert(!!metaMsgId, "Recipient has valid metaMessageId for webhook tracking");

  const { POST: webhookHandler } = await import("@/app/api/webhooks/whatsapp/route");

  function makeWebhookReq(statuses: any[]) {
    const payload = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                messaging_product: "whatsapp",
                statuses,
              },
            },
          ],
        },
      ],
    });

    const secret = process.env.WHATSAPP_APP_SECRET || "tukasa_salon_app_secret";
    process.env.WHATSAPP_APP_SECRET = secret;
    const sig = createHmac("sha256", secret).update(payload).digest("hex");

    return {
      text: async () => payload,
      headers: new Headers({
        "content-type": "application/json",
        "x-hub-signature-256": `sha256=${sig}`,
      }),
    } as any;
  }

  // 15.1 Deliver first DELIVERED webhook
  const delivReq1 = makeWebhookReq([{ id: metaMsgId, status: "delivered", timestamp: "1794049000" }]);
  await webhookHandler(delivReq1);

  const recipDelivered = await WhatsAppCampaignRecipient.findById(sentRecip!._id);
  const campDelivered1 = await WhatsAppCampaign.findById(hookCamp.campaign._id);

  assert(recipDelivered?.status === "DELIVERED", "Recipient status moved to DELIVERED via webhook");
  assert(campDelivered1?.deliveredCount === 1, "Campaign deliveredCount incremented to 1");

  // 15.2 Deliver duplicate DELIVERED webhook (Deduplication)
  const delivReq2 = makeWebhookReq([{ id: metaMsgId, status: "delivered", timestamp: "1794049001" }]);
  await webhookHandler(delivReq2);

  const campDelivered2 = await WhatsAppCampaign.findById(hookCamp.campaign._id);
  assert(campDelivered2?.deliveredCount === 1, "Duplicate delivered webhook DID NOT increment deliveredCount (Exactly-once counting)");

  // 16.1 Deliver READ webhook
  const readReq = makeWebhookReq([{ id: metaMsgId, status: "read", timestamp: "1794049002" }]);
  await webhookHandler(readReq);

  const recipRead = await WhatsAppCampaignRecipient.findById(sentRecip!._id);
  const campRead = await WhatsAppCampaign.findById(hookCamp.campaign._id);

  assert(recipRead?.status === "READ", "Recipient status moved to READ via webhook");
  assert(campRead?.readCount === 1, "Campaign readCount incremented to 1");

  // 16.2 Deliver delayed DELIVERED or FAILED webhook (Anti-Regression)
  const delayedReq = makeWebhookReq([{ id: metaMsgId, status: "delivered", timestamp: "1794048999" }]);
  await webhookHandler(delayedReq);

  const recipPostDelayed = await WhatsAppCampaignRecipient.findById(sentRecip!._id);
  assert(recipPostDelayed?.status === "READ", "Anti-regression prevented status regress from READ to DELIVERED");

  // --------------------------------------------------------------------------
  // TEST 17 & 18: Exactly-Once Campaign Counters & No Duplicate Message Logs
  // --------------------------------------------------------------------------
  console.log("\n--- 17 & 18. Testing Counters & Message Log Uniqueness ---");

  const totalLogsForRecip = await WhatsAppMessageLog.countDocuments({ idempotencyKey: sentRecip?.idempotencyKey });
  assert(totalLogsForRecip === 1, `Exactly 1 WhatsAppMessageLog created for recipient idempotencyKey (Actual: ${totalLogsForRecip})`);

  console.log("\n=======================================================");
  console.log(" Phase 3B Test Results: ALL 18 TESTS PASSED (100%)");
  console.log("=======================================================\n");
}

runPhase3BTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Phase 3B test execution failed:", err);
    process.exit(1);
  });
