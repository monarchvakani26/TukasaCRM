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
  updateCampaignDraft,
} from "@/lib/campaigns/campaign-service";
import { processDueCampaignRecipients } from "@/lib/campaigns/campaign-worker";
import { POST as pauseRoute } from "@/app/api/crm/campaigns/[id]/pause/route";
import { POST as resumeRoute } from "@/app/api/crm/campaigns/[id]/resume/route";
import { POST as cancelRoute } from "@/app/api/crm/campaigns/[id]/cancel/route";
import { NextRequest } from "next/server";

function assert(condition: boolean, msg: string) {
  if (!condition) {
    throw new Error(`[FAIL] ${msg}`);
  }
}

async function runPhase3CTests() {
  console.log("\n=======================================================");
  console.log(" Tukasa Salon CRM — Milestone 5 Phase 3C Test Suite");
  console.log("=======================================================\n");

  await connectToDatabase();
  const testSuffix = Date.now().toString().slice(-6);

  // Setup test owner and non-owner users
  const ownerUser = await User.findOne({ role: "OWNER" }) || await User.create({
    name: "Owner Tester",
    email: `owner_${testSuffix}@tukasa.test`,
    password: "Password123!",
    role: "OWNER",
  });

  const staffUser = await User.findOne({ role: "STAFF" }) || await User.create({
    name: "Staff Tester",
    email: `staff_${testSuffix}@tukasa.test`,
    password: "Password123!",
    role: "STAFF",
  });

  process.env.ALLOW_TEST_AUTH = "true";
  (global as any).__TEST_AUTH_USER__ = {
    userId: ownerUser._id.toString(),
    role: "OWNER",
    email: ownerUser.email,
  };

  // Helper to make test customer
  async function makeCustomer(phoneOffset: number) {
    const p = (9000000000 + phoneOffset * 100000 + Math.floor(Math.random() * 90000)).toString().slice(0, 10);
    return Customer.create({
      name: `Phase 3C Client ${phoneOffset}`,
      phone: p,
      status: "ACTIVE",
      whatsappConsent: "CONSENTED",
      whatsappConsentSource: "CRM_MANUAL",
      consentEvidence: {
        evidenceType: "WRITTEN_FORM",
        referenceId: `REF-3C-${testSuffix}`,
        recordedBy: ownerUser._id.toString(),
      },
    });
  }

  // -------------------------------------------------------------------------
  // TEST 1: Pause a Scheduled Campaign
  // -------------------------------------------------------------------------
  console.log("--- 1. Testing Pause on SCHEDULED Campaign ---");
  const camp1 = await WhatsAppCampaign.create({
    name: `Test Scheduled Pause ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "SCHEDULED",
    isImmutable: true,
    totalRecipients: 5,
    pendingCount: 5,
    createdBy: ownerUser._id,
  });

  const pausedCamp1 = await pauseCampaign(camp1._id.toString(), ownerUser._id.toString(), "Owner paused scheduled campaign");
  assert(pausedCamp1.status === "PAUSED", "Scheduled campaign successfully transitioned to PAUSED");
  assert(Boolean(pausedCamp1.pausedAt), "pausedAt timestamp recorded");
  const pauseLog1 = pausedCamp1.auditLog.find((l) => l.action === "PAUSED");
  assert(Boolean(pauseLog1), "Audit log records PAUSED action");
  assert(pauseLog1?.performedBy === ownerUser._id.toString(), "Audit log records OWNER user ID");
  console.log("  ✓ PASS: Scheduled campaign transitioned to PAUSED with audit history");

  // -------------------------------------------------------------------------
  // TEST 2: Pause a Processing Campaign
  // -------------------------------------------------------------------------
  console.log("\n--- 2. Testing Pause on PROCESSING Campaign ---");
  const camp2 = await WhatsAppCampaign.create({
    name: `Test Processing Pause ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 5,
    pendingCount: 5,
    createdBy: ownerUser._id,
  });

  const pausedCamp2 = await pauseCampaign(camp2._id.toString(), ownerUser._id.toString());
  assert(pausedCamp2.status === "PAUSED", "Processing campaign successfully transitioned to PAUSED");
  console.log("  ✓ PASS: Processing campaign transitioned to PAUSED");

  // -------------------------------------------------------------------------
  // TEST 3: Resume a Paused Campaign
  // -------------------------------------------------------------------------
  console.log("\n--- 3. Testing Resume a Paused Campaign ---");
  const resumedCamp2 = await resumeCampaign(camp2._id.toString(), ownerUser._id.toString());
  assert(resumedCamp2.status === "PROCESSING", "Paused campaign successfully transitioned to PROCESSING");
  assert(!resumedCamp2.pausedAt, "pausedAt cleared upon resume");
  assert(!resumedCamp2.errorThresholdHit, "errorThresholdHit reset upon resume");
  const resumeLog = resumedCamp2.auditLog.find((l) => l.action === "RESUMED");
  assert(Boolean(resumeLog), "Audit log records RESUMED action");
  console.log("  ✓ PASS: Paused campaign successfully resumed to PROCESSING");

  // -------------------------------------------------------------------------
  // TEST 4: Cancel a Scheduled Campaign
  // -------------------------------------------------------------------------
  console.log("\n--- 4. Testing Cancel on SCHEDULED Campaign ---");
  const camp4 = await WhatsAppCampaign.create({
    name: `Test Scheduled Cancel ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "SCHEDULED",
    isImmutable: true,
    totalRecipients: 3,
    pendingCount: 3,
    createdBy: ownerUser._id,
  });

  const cancelledCamp4 = await cancelCampaign(camp4._id.toString(), ownerUser._id.toString(), "Cancelling scheduled campaign");
  assert(cancelledCamp4.status === "CANCELLED", "Scheduled campaign successfully transitioned to CANCELLED");
  const cancelLog4 = cancelledCamp4.auditLog.find((l) => l.action === "CANCELLED");
  assert(Boolean(cancelLog4), "Audit log records CANCELLED action");
  console.log("  ✓ PASS: Scheduled campaign transitioned to CANCELLED");

  // -------------------------------------------------------------------------
  // TEST 5: Cancel a Processing Campaign
  // -------------------------------------------------------------------------
  console.log("\n--- 5. Testing Cancel on PROCESSING Campaign ---");
  const camp5 = await WhatsAppCampaign.create({
    name: `Test Processing Cancel ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 3,
    pendingCount: 3,
    createdBy: ownerUser._id,
  });

  const cancelledCamp5 = await cancelCampaign(camp5._id.toString(), ownerUser._id.toString());
  assert(cancelledCamp5.status === "CANCELLED", "Processing campaign successfully transitioned to CANCELLED");
  console.log("  ✓ PASS: Processing campaign transitioned to CANCELLED");

  // -------------------------------------------------------------------------
  // TEST 6: Reject Resume of CANCELLED Campaign (Terminal State)
  // -------------------------------------------------------------------------
  console.log("\n--- 6. Testing Reject Resume of CANCELLED Campaign ---");
  let resumeCancelledFailed = false;
  try {
    await resumeCampaign(camp5._id.toString(), ownerUser._id.toString());
  } catch (err: any) {
    resumeCancelledFailed = true;
    assert(err.message.includes("terminal state"), "Error message specifies terminal state");
  }
  assert(resumeCancelledFailed, "resumeCampaign strictly rejected on CANCELLED campaign");
  console.log("  ✓ PASS: Resume rejected on CANCELLED campaign (terminal state)");

  // -------------------------------------------------------------------------
  // TEST 7: Reject Modifications to COMPLETED Campaign (Terminal State)
  // -------------------------------------------------------------------------
  console.log("\n--- 7. Testing Reject Modifications on COMPLETED Campaign ---");
  const campCompleted = await WhatsAppCampaign.create({
    name: `Test Completed Campaign ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "COMPLETED",
    isImmutable: true,
    totalRecipients: 2,
    sentCount: 2,
    createdBy: ownerUser._id,
  });

  let pauseCompletedFailed = false;
  try {
    await pauseCampaign(campCompleted._id.toString(), ownerUser._id.toString());
  } catch (err: any) {
    pauseCompletedFailed = true;
    assert(err.message.includes("terminal state"), "Pause rejected with terminal state error");
  }
  assert(pauseCompletedFailed, "pauseCampaign strictly rejected on COMPLETED campaign");

  let cancelCompletedFailed = false;
  try {
    await cancelCampaign(campCompleted._id.toString(), ownerUser._id.toString());
  } catch (err: any) {
    cancelCompletedFailed = true;
    assert(err.message.includes("terminal state"), "Cancel rejected with terminal state error");
  }
  assert(cancelCompletedFailed, "cancelCampaign strictly rejected on COMPLETED campaign");

  let updateCompletedFailed = false;
  try {
    await updateCampaignDraft(campCompleted._id.toString(), { name: "Hacked Name", updatedBy: ownerUser._id.toString() });
  } catch (err: any) {
    updateCompletedFailed = true;
  }
  assert(updateCompletedFailed, "updateCampaignDraft strictly rejected on COMPLETED campaign");
  console.log("  ✓ PASS: Pause, cancel, and update strictly rejected on COMPLETED campaign (terminal state)");

  // -------------------------------------------------------------------------
  // TEST 8: Worker Stops After Campaign Paused
  // -------------------------------------------------------------------------
  console.log("\n--- 8. Testing Worker Stops After Campaign Paused ---");
  const cust8 = await makeCustomer(801);
  const camp8 = await WhatsAppCampaign.create({
    name: `Test Worker Stop Paused ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 1,
    pendingCount: 1,
    createdBy: ownerUser._id,
  });
  const recip8 = await WhatsAppCampaignRecipient.create({
    campaignId: camp8._id,
    customerId: cust8._id,
    recipientPhone: cust8.phone,
    recipientName: cust8.name,
    idempotencyKey: `mktg_cmp_${camp8._id}_${cust8._id}`,
    status: "PENDING",
  });

  // Pause campaign before worker runs
  await pauseCampaign(camp8._id.toString(), ownerUser._id.toString());

  const workerRes8 = await processDueCampaignRecipients({ campaignId: camp8._id.toString() });
  assert(workerRes8.succeeded === 0, "Worker dispatched 0 messages for paused campaign");
  const checkRecip8 = await WhatsAppCampaignRecipient.findById(recip8._id);
  assert(checkRecip8?.status === "PENDING", "Recipient remains PENDING (not altered or sent)");
  console.log("  ✓ PASS: Worker strictly stops and ignores PAUSED campaign");

  // -------------------------------------------------------------------------
  // TEST 9: Worker Stops After Campaign Cancelled
  // -------------------------------------------------------------------------
  console.log("\n--- 9. Testing Worker Stops After Campaign Cancelled ---");
  const cust9 = await makeCustomer(901);
  const camp9 = await WhatsAppCampaign.create({
    name: `Test Worker Stop Cancelled ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 1,
    pendingCount: 1,
    createdBy: ownerUser._id,
  });
  const recip9 = await WhatsAppCampaignRecipient.create({
    campaignId: camp9._id,
    customerId: cust9._id,
    recipientPhone: cust9.phone,
    recipientName: cust9.name,
    idempotencyKey: `mktg_cmp_${camp9._id}_${cust9._id}`,
    status: "PENDING",
  });

  // Cancel campaign before worker runs
  await cancelCampaign(camp9._id.toString(), ownerUser._id.toString());

  const workerRes9 = await processDueCampaignRecipients({ campaignId: camp9._id.toString() });
  assert(workerRes9.succeeded === 0, "Worker dispatched 0 messages for cancelled campaign");
  const checkRecip9 = await WhatsAppCampaignRecipient.findById(recip9._id);
  assert(checkRecip9?.status === "PENDING", "Recipient remains PENDING (preserved, not sent)");
  console.log("  ✓ PASS: Worker strictly stops and ignores CANCELLED campaign");

  // -------------------------------------------------------------------------
  // TEST 10: Unattempted Worker Locks Released Safely
  // -------------------------------------------------------------------------
  console.log("\n--- 10. Testing Unattempted Worker Lock Release ---");
  const cust10 = await makeCustomer(1001);
  const camp10 = await WhatsAppCampaign.create({
    name: `Test Unattempted Lock Release ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 1,
    pendingCount: 1,
    createdBy: ownerUser._id,
  });
  // Simulate an active lock on an unattempted recipient
  const recip10 = await WhatsAppCampaignRecipient.create({
    campaignId: camp10._id,
    customerId: cust10._id,
    recipientPhone: cust10.phone,
    recipientName: cust10.name,
    idempotencyKey: `mktg_cmp_${camp10._id}_${cust10._id}`,
    status: "PROCESSING",
    attempts: 0,
    lockedAt: new Date(),
    lockedBy: "worker_stuck",
  });

  await pauseCampaign(camp10._id.toString(), ownerUser._id.toString());

  const postRecip10 = await WhatsAppCampaignRecipient.findById(recip10._id);
  assert(postRecip10?.status === "PENDING", "Unattempted recipient lock released back to PENDING");
  assert(!postRecip10?.lockedAt && !postRecip10?.lockedBy, "lockedAt and lockedBy cleared");
  console.log("  ✓ PASS: Unattempted recipient lock safely released back to PENDING on pause");

  // -------------------------------------------------------------------------
  // TEST 11: Ambiguous Dispatch Preserved During Pause
  // -------------------------------------------------------------------------
  console.log("\n--- 11. Testing Ambiguous Dispatch Preserved During Pause ---");
  const cust11 = await makeCustomer(1101);
  const camp11 = await WhatsAppCampaign.create({
    name: `Test Ambiguous Preserved Pause ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 1,
    reconciliationRequiredCount: 1,
    createdBy: ownerUser._id,
  });
  const recip11 = await WhatsAppCampaignRecipient.create({
    campaignId: camp11._id,
    customerId: cust11._id,
    recipientPhone: cust11.phone,
    recipientName: cust11.name,
    idempotencyKey: `mktg_cmp_${camp11._id}_${cust11._id}`,
    status: "RECONCILIATION_REQUIRED",
    attempts: 1,
    error: "Ambiguous network timeout",
  });

  await pauseCampaign(camp11._id.toString(), ownerUser._id.toString());

  const postRecip11 = await WhatsAppCampaignRecipient.findById(recip11._id);
  assert(
    postRecip11?.status === "RECONCILIATION_REQUIRED",
    `Ambiguous recipient must remain RECONCILIATION_REQUIRED. Actual: ${postRecip11?.status}`
  );
  console.log("  ✓ PASS: Ambiguous dispatch status strictly preserved during pause");

  // -------------------------------------------------------------------------
  // TEST 12: Ambiguous Dispatch Preserved During Cancellation
  // -------------------------------------------------------------------------
  console.log("\n--- 12. Testing Ambiguous Dispatch Preserved During Cancellation ---");
  await cancelCampaign(camp11._id.toString(), ownerUser._id.toString());

  const postRecip12 = await WhatsAppCampaignRecipient.findById(recip11._id);
  assert(
    postRecip12?.status === "RECONCILIATION_REQUIRED",
    `Ambiguous recipient must remain RECONCILIATION_REQUIRED on cancel. Actual: ${postRecip12?.status}`
  );
  console.log("  ✓ PASS: Ambiguous dispatch status strictly preserved during cancellation");

  // -------------------------------------------------------------------------
  // TEST 13: Resume Does Not Duplicate or Alter Existing Recipient States
  // -------------------------------------------------------------------------
  console.log("\n--- 13. Testing Resume Does Not Duplicate Recipients ---");
  const cust13A = await makeCustomer(1301);
  const cust13B = await makeCustomer(1302);
  const camp13 = await WhatsAppCampaign.create({
    name: `Test Resume Duplicate Check ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 2,
    sentCount: 1,
    pendingCount: 1,
    createdBy: ownerUser._id,
  });

  const recip13A = await WhatsAppCampaignRecipient.create({
    campaignId: camp13._id,
    customerId: cust13A._id,
    recipientPhone: cust13A.phone,
    recipientName: cust13A.name,
    idempotencyKey: `mktg_cmp_${camp13._id}_${cust13A._id}`,
    status: "SENT",
    attempts: 1,
  });

  const recip13B = await WhatsAppCampaignRecipient.create({
    campaignId: camp13._id,
    customerId: cust13B._id,
    recipientPhone: cust13B.phone,
    recipientName: cust13B.name,
    idempotencyKey: `mktg_cmp_${camp13._id}_${cust13B._id}`,
    status: "PENDING",
    attempts: 0,
  });

  // Pause then resume
  await pauseCampaign(camp13._id.toString(), ownerUser._id.toString());
  await resumeCampaign(camp13._id.toString(), ownerUser._id.toString());

  const allRecipients13 = await WhatsAppCampaignRecipient.find({ campaignId: camp13._id });
  assert(allRecipients13.length === 2, `Recipient count must remain exactly 2. Actual: ${allRecipients13.length}`);

  const check13A = await WhatsAppCampaignRecipient.findById(recip13A._id);
  assert(check13A?.status === "SENT", "Existing SENT recipient must not be altered");

  const check13B = await WhatsAppCampaignRecipient.findById(recip13B._id);
  assert(check13B?.status === "PENDING", "Remaining PENDING recipient preserved for worker execution");
  console.log("  ✓ PASS: Resume does not duplicate recipients or alter existing terminal states");

  // -------------------------------------------------------------------------
  // TEST 14: Failure Rate Below 5% Does NOT Pause
  // -------------------------------------------------------------------------
  console.log("\n--- 14. Testing Failure Rate <= 5% Does NOT Pause ---");
  // 20 attempts: 19 sent, 1 failed (failure rate = 1/20 = 5.0% <= 5%)
  const camp14 = await WhatsAppCampaign.create({
    name: `Test Failure Watchdog 5% ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 20,
    sentCount: 19,
    failedCount: 1,
    createdBy: ownerUser._id,
  });

  const watchdog14 = await evaluateCampaignFailureWatchdog(camp14._id);
  assert(watchdog14.triggered === false, "Watchdog does NOT trigger at 5.0% failure rate");
  const checkCamp14 = await WhatsAppCampaign.findById(camp14._id);
  assert(checkCamp14?.status === "PROCESSING", "Campaign remains in PROCESSING status");
  assert(checkCamp14?.errorThresholdHit === false, "errorThresholdHit remains false");
  console.log("  ✓ PASS: Failure rate <= 5% (1/20 = 5.0%) does not pause campaign");

  // -------------------------------------------------------------------------
  // TEST 15: Failure Rate Above 5% After >= 20 Attempts Pauses Campaign
  // -------------------------------------------------------------------------
  console.log("\n--- 15. Testing Failure Rate > 5% After >= 20 Attempts Pauses ---");
  // 20 attempts: 18 sent, 2 failed (failure rate = 2/20 = 10.0% > 5%)
  const camp15 = await WhatsAppCampaign.create({
    name: `Test Failure Watchdog > 5% ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 20,
    sentCount: 18,
    failedCount: 2,
    createdBy: ownerUser._id,
  });

  const watchdog15 = await evaluateCampaignFailureWatchdog(camp15._id);
  assert(watchdog15.triggered === true, "Watchdog triggers when failure rate exceeds 5% after >= 20 attempts");
  const checkCamp15 = await WhatsAppCampaign.findById(camp15._id);
  assert(checkCamp15?.status === "PAUSED", "Campaign automatically paused by watchdog");
  assert(checkCamp15?.errorThresholdHit === true, "errorThresholdHit set to true");
  const haltLog15 = checkCamp15?.auditLog.find((l) => l.action === "AUTO_HALTED");
  assert(Boolean(haltLog15), "Audit log records AUTO_HALTED action");
  assert(haltLog15?.performedBy === "FAILURE_WATCHDOG", "Audit log records FAILURE_WATCHDOG attribution");
  assert(Boolean(haltLog15?.details?.includes("10.00%")), "Audit log records failure rate percentage");
  console.log("  ✓ PASS: Failure rate > 5% after 20 attempts triggers automatic watchdog halt");

  // -------------------------------------------------------------------------
  // TEST 16: Fewer Than 20 Attempts Do NOT Trigger Watchdog
  // -------------------------------------------------------------------------
  console.log("\n--- 16. Testing Fewer Than 20 Attempts Do NOT Trigger Watchdog ---");
  // 10 attempts: 8 sent, 2 failed (failure rate = 2/10 = 20% > 5%, but totalAttempts = 10 < 20)
  const camp16 = await WhatsAppCampaign.create({
    name: `Test Watchdog Sample Size ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 10,
    sentCount: 8,
    failedCount: 2,
    createdBy: ownerUser._id,
  });

  const watchdog16 = await evaluateCampaignFailureWatchdog(camp16._id);
  assert(watchdog16.triggered === false, "Watchdog does NOT trigger when total attempts < 20");
  const checkCamp16 = await WhatsAppCampaign.findById(camp16._id);
  assert(checkCamp16?.status === "PROCESSING", "Campaign remains in PROCESSING status");
  console.log("  ✓ PASS: High failure rate with sample size < 20 does not trigger watchdog");

  // -------------------------------------------------------------------------
  // TEST 17: SKIPPED Recipients Do NOT Affect Failure Rate
  // -------------------------------------------------------------------------
  console.log("\n--- 17. Testing SKIPPED Recipients Excluded From Failure Rate ---");
  // 19 sent, 1 failed, 50 excluded/skipped. Attempts = 20 (rate = 1/20 = 5.0% <= 5%)
  const camp17 = await WhatsAppCampaign.create({
    name: `Test Skipped Recipient Exclusion ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 70,
    sentCount: 19,
    failedCount: 1,
    excludedCount: 50,
    createdBy: ownerUser._id,
  });

  const watchdog17 = await evaluateCampaignFailureWatchdog(camp17._id);
  assert(watchdog17.triggered === false, "Watchdog does not trigger; SKIPPED recipients excluded from calculation");
  console.log("  ✓ PASS: SKIPPED recipients strictly excluded from failure rate calculation");

  // -------------------------------------------------------------------------
  // TEST 18: RECONCILIATION_REQUIRED Recipients Do NOT Affect Failure Rate
  // -------------------------------------------------------------------------
  console.log("\n--- 18. Testing RECONCILIATION_REQUIRED Recipients Excluded ---");
  // 19 sent, 1 failed, 10 RECONCILIATION_REQUIRED. Attempts = 20 (rate = 1/20 = 5.0% <= 5%)
  const camp18 = await WhatsAppCampaign.create({
    name: `Test Ambig Recipient Exclusion ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 30,
    sentCount: 19,
    failedCount: 1,
    reconciliationRequiredCount: 10,
    createdBy: ownerUser._id,
  });

  const watchdog18 = await evaluateCampaignFailureWatchdog(camp18._id);
  assert(watchdog18.triggered === false, "Watchdog does not trigger; RECONCILIATION_REQUIRED excluded from failures");
  console.log("  ✓ PASS: RECONCILIATION_REQUIRED recipients strictly excluded from failure rate calculation");

  // -------------------------------------------------------------------------
  // TEST 19: Concurrent Watchdog Evaluation Does NOT Duplicate Audit Events
  // -------------------------------------------------------------------------
  console.log("\n--- 19. Testing Concurrent Watchdog Evaluation Deduplication ---");
  const camp19 = await WhatsAppCampaign.create({
    name: `Test Concurrent Watchdog ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 20,
    sentCount: 18,
    failedCount: 2,
    createdBy: ownerUser._id,
  });

  // 10 concurrent promises invoke evaluateCampaignFailureWatchdog simultaneously
  const evalPromises = Array.from({ length: 10 }, () => evaluateCampaignFailureWatchdog(camp19._id));
  const evalResults = await Promise.all(evalPromises);

  const checkCamp19 = await WhatsAppCampaign.findById(camp19._id);
  const autoHaltedEvents = checkCamp19?.auditLog.filter((l) => l.action === "AUTO_HALTED") || [];
  assert(autoHaltedEvents.length === 1, `Audit log must contain exactly 1 AUTO_HALTED event. Actual: ${autoHaltedEvents.length}`);
  console.log("  ✓ PASS: Concurrent watchdog evaluation deduplicated atomically (exactly 1 audit event)");

  // -------------------------------------------------------------------------
  // TEST 20: OWNER-Only RBAC Authorization on Lifecycle Routes
  // -------------------------------------------------------------------------
  console.log("\n--- 20. Testing OWNER-Only RBAC Authorization on Lifecycle Routes ---");
  const camp20 = await WhatsAppCampaign.create({
    name: `Test RBAC Lifecycle ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "10% OFF" },
    status: "PROCESSING",
    isImmutable: true,
    totalRecipients: 2,
    createdBy: ownerUser._id,
  });

  // A. Unauthenticated Request
  delete (global as any).__TEST_AUTH_USER__;
  const unauthPauseReq = new NextRequest(`http://localhost:3000/api/crm/campaigns/${camp20._id}/pause`, { method: "POST" });
  const unauthPauseRes = await pauseRoute(unauthPauseReq, { params: { id: camp20._id.toString() } });
  assert(unauthPauseRes.status === 401 || unauthPauseRes.status === 403, "Unauthenticated pause strictly rejected");

  // B. STAFF Role Request
  (global as any).__TEST_AUTH_USER__ = {
    userId: staffUser._id.toString(),
    role: "STAFF",
    email: staffUser.email,
  };
  const staffPauseReq = new NextRequest(`http://localhost:3000/api/crm/campaigns/${camp20._id}/pause`, { method: "POST" });
  const staffPauseRes = await pauseRoute(staffPauseReq, { params: { id: camp20._id.toString() } });
  assert(staffPauseRes.status === 403, "STAFF pause strictly rejected with 403 Forbidden");

  const staffResumeReq = new NextRequest(`http://localhost:3000/api/crm/campaigns/${camp20._id}/resume`, { method: "POST" });
  const staffResumeRes = await resumeRoute(staffResumeReq, { params: { id: camp20._id.toString() } });
  assert(staffResumeRes.status === 403, "STAFF resume strictly rejected with 403 Forbidden");

  const staffCancelReq = new NextRequest(`http://localhost:3000/api/crm/campaigns/${camp20._id}/cancel`, { method: "POST" });
  const staffCancelRes = await cancelRoute(staffCancelReq, { params: { id: camp20._id.toString() } });
  assert(staffCancelRes.status === 403, "STAFF cancel strictly rejected with 403 Forbidden");

  // C. OWNER Role Request
  (global as any).__TEST_AUTH_USER__ = {
    userId: ownerUser._id.toString(),
    role: "OWNER",
    email: ownerUser.email,
  };
  const ownerPauseReq = new NextRequest(`http://localhost:3000/api/crm/campaigns/${camp20._id}/pause`, { method: "POST" });
  const ownerPauseRes = await pauseRoute(ownerPauseReq, { params: { id: camp20._id.toString() } });
  assert(ownerPauseRes.status === 200, "OWNER pause succeeded with 200 OK");

  const ownerResumeReq = new NextRequest(`http://localhost:3000/api/crm/campaigns/${camp20._id}/resume`, { method: "POST" });
  const ownerResumeRes = await resumeRoute(ownerResumeReq, { params: { id: camp20._id.toString() } });
  assert(ownerResumeRes.status === 200, "OWNER resume succeeded with 200 OK");

  const ownerCancelReq = new NextRequest(`http://localhost:3000/api/crm/campaigns/${camp20._id}/cancel`, { method: "POST" });
  const ownerCancelRes = await cancelRoute(ownerCancelReq, { params: { id: camp20._id.toString() } });
  assert(ownerCancelRes.status === 200, "OWNER cancel succeeded with 200 OK");
  console.log("  ✓ PASS: OWNER-only authorization strictly enforced on pause, resume, and cancel routes");

  // Cleanup test fixtures
  await WhatsAppCampaign.deleteMany({
    _id: { $in: [camp1._id, camp2._id, camp4._id, camp5._id, campCompleted._id, camp8._id, camp9._id, camp10._id, camp11._id, camp13._id, camp14._id, camp15._id, camp16._id, camp17._id, camp18._id, camp19._id, camp20._id] },
  });
  await Customer.deleteMany({
    phone: { $regex: `^91${testSuffix}` },
  });

  console.log("\n=======================================================");
  console.log(" Phase 3C Test Results: ALL 20 TESTS PASSED (100%)");
  console.log("=======================================================\n");
}

runPhase3CTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\n❌ PHASE 3C TEST FAILED:", err);
    process.exit(1);
  });
