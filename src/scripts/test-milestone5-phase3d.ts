import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { RetentionRule } from "@/lib/db/models/RetentionRule";
import { RetentionExecutionClaim } from "@/lib/db/models/RetentionExecutionClaim";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { Customer } from "@/lib/db/models/Customer";
import { Appointment } from "@/lib/db/models/Appointment";
import { Service } from "@/lib/db/models/Service";
import { User } from "@/lib/db/models/User";
import {
  seedDefaultRetentionRules,
  listRetentionRules,
  getRetentionRuleById,
  updateRetentionRule,
  computeNextRunTime,
  getKolkataDateString,
} from "@/lib/retention/retention-service";
import {
  evaluateSingleRetentionRule,
  evaluateRetentionAutomations,
} from "@/lib/retention/retention-evaluator";
import { processDueCampaignRecipients } from "@/lib/campaigns/campaign-worker";
import { GET as getRulesRoute } from "@/app/api/crm/retention-rules/route";
import {
  GET as getSingleRuleRoute,
  PATCH as patchRuleRoute,
} from "@/app/api/crm/retention-rules/[id]/route";
import { POST as triggerRuleRoute } from "@/app/api/crm/retention-rules/[id]/trigger/route";
import { NextRequest } from "next/server";

function assert(condition: boolean, msg: string) {
  if (!condition) {
    throw new Error(`[FAIL] ${msg}`);
  }
}

async function runPhase3DTests() {
  console.log("\n================================================================================");
  console.log(" Tukasa Salon CRM — Milestone 5 Phase 3D Retention & Win-Back Test Suite");
  console.log("================================================================================\n");

  await connectToDatabase();
  const testSuffix = Date.now().toString().slice(-6);

  // Clean test execution claims and retention campaigns so test run is fully repeatable
  const todayStr = getKolkataDateString(new Date());
  await RetentionExecutionClaim.deleteMany({
    executionDate: { $in: [todayStr, "2026-11-20", "2026-11-25", "2026-11-28"] },
  });
  await WhatsAppCampaign.deleteMany({
    creationIdempotencyKey: { $regex: /^retention_/ },
  });

  // Setup Owner & Staff Users
  const ownerUser =
    (await User.findOne({ role: "OWNER" })) ||
    (await User.create({
      name: "Owner Tester 3D",
      email: `owner_3d_${testSuffix}@tukasa.test`,
      password: "Password123!",
      role: "OWNER",
    }));

  const staffUser =
    (await User.findOne({ role: "STAFF" })) ||
    (await User.create({
      name: "Staff Tester 3D",
      email: `staff_3d_${testSuffix}@tukasa.test`,
      password: "Password123!",
      role: "STAFF",
    }));

  process.env.ALLOW_TEST_AUTH = "true";
  (global as any).__TEST_AUTH_USER__ = {
    userId: ownerUser._id.toString(),
    role: "OWNER",
    email: ownerUser.email,
  };

  // Setup a test salon service
  const testService =
    (await Service.findOne({ name: "Luxury Hair Spa" })) ||
    (await Service.create({
      name: "Luxury Hair Spa",
      price: 1500,
      durationMinutes: 60,
      category: "HAIR_SPA",
      isActive: true,
    }));

  let phoneSeq = 1;
  async function makeCustomer(
    prefix: string,
    overrides?: {
      consent?: string;
      status?: string;
      cooldownUntil?: Date;
      birthday?: { day: number; month: number; year?: number };
      lastBirthdayYear?: number;
    }
  ) {
    const phone = (9300000000 + (parseInt(testSuffix, 10) % 60000) * 1000 + phoneSeq++).toString().slice(0, 10);
    const consent = overrides?.consent ?? "CONSENTED";
    return Customer.create({
      name: `Client 3D ${prefix}_${phoneSeq}`,
      phone,
      status: overrides?.status ?? "ACTIVE",
      whatsappConsent: consent,
      whatsappConsentSource: "CRM_MANUAL",
      consentEvidence:
        consent === "CONSENTED"
          ? {
            evidenceType: "WRITTEN_FORM",
            referenceId: `REF-3D-${testSuffix}`,
            recordedBy: ownerUser._id.toString(),
          }
          : undefined,
      marketingCooldownUntil: overrides?.cooldownUntil,
      birthday: overrides?.birthday,
      lastBirthdayCampaignYear: overrides?.lastBirthdayYear,
    });
  }

  async function makeCompletedAppointment(
    customer: any,
    daysAgo: number,
    status: any = "COMPLETED"
  ) {
    const startAt = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
    const endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
    const dateStr = getKolkataDateString(startAt);

    return Appointment.create({
      bookingReference: `TUK-3D-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      customerId: customer._id,
      serviceId: testService._id,
      date: dateStr,
      startTime: "11:00",
      endTime: "12:00",
      startAt,
      endAt,
      status,
      source: "ONLINE_BOOKING",
      price: 1500,
    });
  }

  // -------------------------------------------------------------------------
  // TEST 1: Default Rule Seeding & Idempotency
  // -------------------------------------------------------------------------
  console.log("--- 1. Testing Default Retention Rule Seeding & Idempotency ---");
  const seedResult1 = await seedDefaultRetentionRules();
  assert(seedResult1.seededCount + seedResult1.existingCount >= 5, "All 5 default retention rules present");

  const rulesList = await listRetentionRules();
  assert(rulesList.length >= 5, `Expected at least 5 rules. Actual: ${rulesList.length}`);

  const typesFound = rulesList.map((r) => r.type);
  assert(typesFound.includes("SERVICE_REMINDER_30"), "Found 30-day return reminder rule");
  assert(typesFound.includes("SERVICE_REMINDER_45"), "Found 45-day return reminder rule");
  assert(typesFound.includes("SERVICE_REMINDER_60"), "Found 60-day return reminder rule");
  assert(typesFound.includes("BIRTHDAY_GREETING"), "Found birthday greeting rule");
  assert(typesFound.includes("INACTIVE_WINBACK_90"), "Found 90-day win-back rule");

  // Re-seed: must be safe and idempotent, never overwriting existing owner modifications
  const rule30 = rulesList.find((r) => r.type === "SERVICE_REMINDER_30")!;
  await updateRetentionRule(rule30._id.toString(), { cooldownDays: 21 });
  const seedResult2 = await seedDefaultRetentionRules();
  assert(seedResult2.seededCount === 0, "Repeated seeding created ZERO new rules");

  const preservedRule30 = await getRetentionRuleById(rule30._id.toString());
  assert(preservedRule30?.cooldownDays === 21, "Owner customized cooldown (21 days) was strictly preserved during re-seed");
  // Restore back to 14
  await updateRetentionRule(rule30._id.toString(), { cooldownDays: 14 });
  console.log("  ✓ PASS: Seeding is idempotent and preserves owner customizations");

  // -------------------------------------------------------------------------
  // TEST 2: 30-Day Return Reminder Eligibility (Completed Appointment 30 Days Ago)
  // -------------------------------------------------------------------------
  console.log("\n--- 2. Testing 30-Day Return Reminder Eligibility ---");
  const cust30 = await makeCustomer("remind30");
  await makeCompletedAppointment(cust30, 30);

  const evalDateToday = new Date();
  const summary30 = await evaluateRetentionAutomations({
    evalDate: evalDateToday,
    ruleType: "SERVICE_REMINDER_30",
    force: true,
  });

  const rule30Result = summary30.results.find((r) => r.ruleType === "SERVICE_REMINDER_30");
  assert(Boolean(rule30Result?.evaluated), "30-day rule was evaluated");
  assert(Boolean(rule30Result?.campaignCreated), "Campaign was created for 30-day reminder");
  assert(rule30Result!.eligibleCount >= 1, `Eligible count >= 1. Actual: ${rule30Result?.eligibleCount}`);

  // Verify recipient persisted in database with status PENDING
  const recip30 = await WhatsAppCampaignRecipient.findOne({
    campaignId: rule30Result?.campaignId,
    customerId: cust30._id,
  });
  assert(Boolean(recip30), "Recipient job persisted in MongoDB");
  assert(recip30?.status === "PENDING", "Recipient initialized to PENDING");
  assert(recip30?.recipientPhone === cust30.phone, "Recipient phone matches customer");
  console.log("  ✓ PASS: 30-day return reminder successfully identified customer and created persistent campaign");

  // -------------------------------------------------------------------------
  // TEST 3: 45-Day & 60-Day Return Reminder Eligibility
  // -------------------------------------------------------------------------
  console.log("\n--- 3. Testing 45-Day & 60-Day Return Reminder Eligibility ---");
  const cust45 = await makeCustomer("remind45");
  await makeCompletedAppointment(cust45, 45);

  const cust60 = await makeCustomer("remind60");
  await makeCompletedAppointment(cust60, 60);

  const summary45 = await evaluateRetentionAutomations({
    evalDate: new Date(Date.now() + 1000), // distinct timestamp for claim
    ruleType: "SERVICE_REMINDER_45",
    force: true,
  });
  const res45 = summary45.results.find((r) => r.ruleType === "SERVICE_REMINDER_45");
  assert(Boolean(res45?.campaignCreated), "45-day campaign created");
  const recip45 = await WhatsAppCampaignRecipient.findOne({
    campaignId: res45?.campaignId,
    customerId: cust45._id,
  });
  assert(Boolean(recip45), "Recipient for 45-day reminder created");

  const summary60 = await evaluateRetentionAutomations({
    evalDate: new Date(Date.now() + 2000),
    ruleType: "SERVICE_REMINDER_60",
    force: true,
  });
  const res60 = summary60.results.find((r) => r.ruleType === "SERVICE_REMINDER_60");
  assert(Boolean(res60?.campaignCreated), "60-day campaign created");
  const recip60 = await WhatsAppCampaignRecipient.findOne({
    campaignId: res60?.campaignId,
    customerId: cust60._id,
  });
  assert(Boolean(recip60), "Recipient for 60-day reminder created");
  console.log("  ✓ PASS: 45-day and 60-day return reminders evaluate accurately");

  // -------------------------------------------------------------------------
  // TEST 4: 90-Day VIP Win-Back Eligibility
  // -------------------------------------------------------------------------
  console.log("\n--- 4. Testing 90-Day VIP Win-Back Eligibility ---");
  const cust90 = await makeCustomer("winback90");
  await makeCompletedAppointment(cust90, 95); // 95 days ago >= 90 days

  const summary90 = await evaluateRetentionAutomations({
    evalDate: new Date(Date.now() + 3000),
    ruleType: "INACTIVE_WINBACK_90",
    force: true,
  });
  const res90 = summary90.results.find((r) => r.ruleType === "INACTIVE_WINBACK_90");
  assert(Boolean(res90?.campaignCreated), "90-day win-back campaign created");
  const recip90 = await WhatsAppCampaignRecipient.findOne({
    campaignId: res90?.campaignId,
    customerId: cust90._id,
  });
  assert(Boolean(recip90), "Recipient for 90-day win-back created");
  console.log("  ✓ PASS: 90-day win-back campaign created for inactive client");

  // -------------------------------------------------------------------------
  // TEST 5: Returning Customer Ineligibility (Service Completed Since Outdated Reminder)
  // -------------------------------------------------------------------------
  console.log("\n--- 5. Testing Returning Customer Ineligibility ---");
  // Customer had an appointment 30 days ago, BUT came back and completed a service 3 days ago!
  const returningCust = await makeCustomer("returned");
  await makeCompletedAppointment(returningCust, 30);
  await makeCompletedAppointment(returningCust, 3); // 3 days ago

  const returnSummary = await evaluateRetentionAutomations({
    evalDate: new Date(Date.now() + 4000),
    ruleType: "SERVICE_REMINDER_30",
    force: true,
  });
  const resReturn = returnSummary.results.find((r) => r.ruleType === "SERVICE_REMINDER_30");
  const returnedRecip = resReturn?.campaignId
    ? await WhatsAppCampaignRecipient.findOne({
      campaignId: resReturn.campaignId,
      customerId: returningCust._id,
    })
    : null;
  assert(!returnedRecip, "Customer who returned 3 days ago is strictly INELIGIBLE for outdated 30-day reminder");
  console.log("  ✓ PASS: Returning customer is strictly ineligible for outdated reminder");

  // -------------------------------------------------------------------------
  // TEST 6: Non-Completed Appointments Ignored as Service History
  // -------------------------------------------------------------------------
  console.log("\n--- 6. Testing Non-Completed Appointments Ignored as Service History ---");
  const cancelledCust = await makeCustomer("cancelled");
  // Customer has CANCELLED appointment 30 days ago, but NO completed appointment
  await makeCompletedAppointment(cancelledCust, 30, "CANCELLED");

  const cancelSummary = await evaluateRetentionAutomations({
    evalDate: new Date(Date.now() + 5000),
    ruleType: "SERVICE_REMINDER_30",
    force: true,
  });
  const resCancel = cancelSummary.results.find((r) => r.ruleType === "SERVICE_REMINDER_30");
  const cancelledRecip = resCancel?.campaignId
    ? await WhatsAppCampaignRecipient.findOne({
      campaignId: resCancel.campaignId,
      customerId: cancelledCust._id,
    })
    : null;
  assert(!cancelledRecip, "Cancelled appointment does NOT qualify customer for service reminder");
  console.log("  ✓ PASS: Only COMPLETED appointments count as service history");

  // -------------------------------------------------------------------------
  // TEST 7: Birthday Campaign Matching & Same-Year Duplicate Prevention
  // -------------------------------------------------------------------------
  console.log("\n--- 7. Testing Birthday Campaign Matching & Duplicate Prevention ---");
  // Get today's day, month, year in Asia/Kolkata
  const istOffsetMs = 330 * 60 * 1000;
  const istNow = new Date(Date.now() + istOffsetMs);
  const currentMonth = istNow.getUTCMonth() + 1;
  const currentDay = istNow.getUTCDate();
  const currentYear = istNow.getUTCFullYear();

  // Customer A: Birthday today, has NOT received greeting this year
  const bdayCustA = await makeCustomer("bdayA", {
    birthday: { day: currentDay, month: currentMonth, year: 1995 },
  });

  // Customer B: Birthday today, but ALREADY received greeting this year
  const bdayCustB = await makeCustomer("bdayB", {
    birthday: { day: currentDay, month: currentMonth, year: 1990 },
    lastBirthdayYear: currentYear,
  });

  // Customer C: Birthday is next month
  const bdayCustC = await makeCustomer("bdayC", {
    birthday: { day: currentDay, month: (currentMonth % 12) + 1, year: 1992 },
  });

  const bdaySummary = await evaluateRetentionAutomations({
    evalDate: new Date(Date.now() + 6000),
    ruleType: "BIRTHDAY_GREETING",
    force: true,
  });

  const resBday = bdaySummary.results.find((r) => r.ruleType === "BIRTHDAY_GREETING");
  assert(Boolean(resBday?.campaignCreated), "Birthday campaign created");

  const recipA = await WhatsAppCampaignRecipient.findOne({
    campaignId: resBday?.campaignId,
    customerId: bdayCustA._id,
  });
  assert(Boolean(recipA), "Eligible customer A included in birthday campaign");

  const recipB = await WhatsAppCampaignRecipient.findOne({
    campaignId: resBday?.campaignId,
    customerId: bdayCustB._id,
  });
  assert(!recipB, "Customer B who already received greeting this year strictly EXCLUDED");

  const recipC = await WhatsAppCampaignRecipient.findOne({
    campaignId: resBday?.campaignId,
    customerId: bdayCustC._id,
  });
  assert(!recipC, "Customer C with different birthday month strictly EXCLUDED");

  // Verify Customer A's lastBirthdayCampaignYear updated to current year
  const freshCustA = await Customer.findById(bdayCustA._id);
  assert(freshCustA?.lastBirthdayCampaignYear === currentYear, "Customer A marked with current birthday campaign year");
  console.log("  ✓ PASS: Birthday matching and same-year duplicate prevention verified");

  // -------------------------------------------------------------------------
  // TEST 8: Seven-Day Marketing Cooldown Exclusion
  // -------------------------------------------------------------------------
  console.log("\n--- 8. Testing Marketing Cooldown Exclusion ---");
  const cooldownCust = await makeCustomer("cooldown", {
    cooldownUntil: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000), // 4 days in future
  });
  await makeCompletedAppointment(cooldownCust, 30);

  const cooldownSummary = await evaluateRetentionAutomations({
    evalDate: new Date(Date.now() + 7000),
    ruleType: "SERVICE_REMINDER_30",
    force: true,
  });
  const resCooldown = cooldownSummary.results.find((r) => r.ruleType === "SERVICE_REMINDER_30");
  const cooldownRecip = resCooldown?.campaignId
    ? await WhatsAppCampaignRecipient.findOne({
      campaignId: resCooldown.campaignId,
      customerId: cooldownCust._id,
    })
    : null;
  assert(!cooldownRecip, "Customer on active 7-day marketing cooldown strictly EXCLUDED from campaign");
  console.log("  ✓ PASS: Customer on active marketing cooldown excluded");

  // -------------------------------------------------------------------------
  // TEST 9: Consent Status & Opt-Out Inviolability
  // -------------------------------------------------------------------------
  console.log("\n--- 9. Testing Opt-Out & Non-Consented Customer Exclusion ---");
  const optedOutCust = await makeCustomer("optout", { consent: "OPTED_OUT" });
  await makeCompletedAppointment(optedOutCust, 30);

  const pendingCust = await makeCustomer("pending", { consent: "PENDING" });
  await makeCompletedAppointment(pendingCust, 30);

  const blockedCust = await makeCustomer("blocked", { status: "BLOCKED" });
  await makeCompletedAppointment(blockedCust, 30);

  const consentSummary = await evaluateRetentionAutomations({
    evalDate: new Date(Date.now() + 8000),
    ruleType: "SERVICE_REMINDER_30",
    force: true,
  });
  const resConsent = consentSummary.results.find((r) => r.ruleType === "SERVICE_REMINDER_30");

  if (resConsent?.campaignId) {
    const optRecip = await WhatsAppCampaignRecipient.findOne({
      campaignId: resConsent.campaignId,
      customerId: optedOutCust._id,
    });
    assert(!optRecip, "OPTED_OUT customer strictly EXCLUDED");

    const pendRecip = await WhatsAppCampaignRecipient.findOne({
      campaignId: resConsent.campaignId,
      customerId: pendingCust._id,
    });
    assert(!pendRecip, "PENDING consent customer strictly EXCLUDED");

    const blockRecip = await WhatsAppCampaignRecipient.findOne({
      campaignId: resConsent.campaignId,
      customerId: blockedCust._id,
    });
    assert(!blockRecip, "BLOCKED customer strictly EXCLUDED");
  }
  console.log("  ✓ PASS: Consent and opt-out exclusions strictly enforced");

  // -------------------------------------------------------------------------
  // TEST 10: Atomic Claims Prevent Duplicate Invocations
  // -------------------------------------------------------------------------
  console.log("\n--- 10. Testing Atomic Claims Prevent Duplicate Invocations ---");
  const testRule = await RetentionRule.findOne({ type: "SERVICE_REMINDER_30" });
  assert(Boolean(testRule), "Test rule found");

  const specificEvalDate = new Date("2026-11-20T09:30:00.000Z");
  const evalDateStr = getKolkataDateString(specificEvalDate);

  // First invocation claims and succeeds
  const eval1 = await evaluateSingleRetentionRule(testRule!, {
    evalDate: specificEvalDate,
    workerId: "cron_worker_1",
    force: true,
  });
  assert(!eval1.skipped, "First invocation was not skipped");

  // Second invocation for same rule and same date: MUST be skipped via atomic claim
  const eval2 = await evaluateSingleRetentionRule(testRule!, {
    evalDate: specificEvalDate,
    workerId: "cron_worker_2",
    force: true,
  });
  assert(eval2.skipped === true, "Second invocation for same date strictly SKIPPED");
  assert(Boolean(eval2.skipReason?.includes("ALREADY_EXECUTED")), "Skip reason records already executed");
  console.log("  ✓ PASS: Atomic claims guarantee exactly-once rule execution per date");

  // -------------------------------------------------------------------------
  // TEST 11: Concurrent Evaluator Invocations (Simultaneous Worker Race)
  // -------------------------------------------------------------------------
  console.log("\n--- 11. Testing Concurrent Evaluator Invocations ---");
  const concurrentDate = new Date("2026-11-25T09:30:00.000Z");

  const concurrentPromises = Array.from({ length: 5 }, (_, idx) =>
    evaluateSingleRetentionRule(testRule!, {
      evalDate: concurrentDate,
      workerId: `concurrent_evaluator_${idx}`,
      force: true,
    })
  );

  const concurrentResults = await Promise.all(concurrentPromises);
  const executedCount = concurrentResults.filter((r) => !r.skipped).length;
  const skippedCount = concurrentResults.filter((r) => r.skipped).length;

  assert(executedCount === 1, `Exactly 1 concurrent evaluator executed. Actual: ${executedCount}`);
  assert(skippedCount === 4, `The other 4 concurrent evaluators were cleanly skipped. Actual: ${skippedCount}`);
  console.log("  ✓ PASS: 5 concurrent evaluators resolved to exactly 1 execution; zero duplicate campaigns");

  // -------------------------------------------------------------------------
  // TEST 12: Campaign Worker Integration (Queue Worker Processes Recipients)
  // -------------------------------------------------------------------------
  console.log("\n--- 12. Testing Campaign Worker Integration ---");
  // Create a retention rule campaign with 2 recipients
  const workerCust1 = await makeCustomer("w1");
  const workerCust2 = await makeCustomer("w2");

  const workerCamp = await WhatsAppCampaign.create({
    name: `Retention Worker Integration ${testSuffix}`,
    type: "PROMOTIONAL",
    templateName: "promotional_offer",
    templateParameters: { offerText: "VIP Retention Offer" },
    status: "SCHEDULED",
    isImmutable: true,
    scheduledFor: new Date(),
    totalRecipients: 2,
    eligibleCount: 2,
    pendingCount: 2,
    createdBy: ownerUser._id,
  });

  await WhatsAppCampaignRecipient.create({
    campaignId: workerCamp._id,
    customerId: workerCust1._id,
    recipientPhone: workerCust1.phone,
    recipientName: workerCust1.name,
    idempotencyKey: `camp_${workerCamp._id}_${workerCust1._id}`,
    status: "PENDING",
    attempts: 0,
  });

  await WhatsAppCampaignRecipient.create({
    campaignId: workerCamp._id,
    customerId: workerCust2._id,
    recipientPhone: workerCust2.phone,
    recipientName: workerCust2.name,
    idempotencyKey: `camp_${workerCamp._id}_${workerCust2._id}`,
    status: "PENDING",
    attempts: 0,
  });

  // Run the existing campaign queue worker
  const workerResult = await processDueCampaignRecipients({
    campaignId: workerCamp._id.toString(),
    batchSize: 10,
  });

  assert(workerResult.succeeded === 2, `Worker dispatched 2 recipients. Actual: ${workerResult.succeeded}`);
  const postWorkerCamp = await WhatsAppCampaign.findById(workerCamp._id);
  assert(postWorkerCamp?.sentCount === 2, `Campaign sentCount incremented to 2. Actual: ${postWorkerCamp?.sentCount}`);

  // Customer cooldowns were applied by worker
  const freshWorkerCust1 = await Customer.findById(workerCust1._id);
  assert(Boolean(freshWorkerCust1?.marketingCooldownUntil), "Customer marketing cooldown applied after worker dispatch");
  console.log("  ✓ PASS: Existing campaign queue worker seamlessly dispatched retention recipients");

  // -------------------------------------------------------------------------
  // TEST 13: OWNER-Only RBAC Protection on Retention Endpoints
  // -------------------------------------------------------------------------
  console.log("\n--- 13. Testing OWNER-Only RBAC Authorization on Retention Routes ---");

  // 13.1 Unauthenticated request
  (global as any).__TEST_AUTH_USER__ = null;
  const unauthReq = new NextRequest("http://localhost:3000/api/crm/retention-rules");
  const unauthRes = await getRulesRoute(unauthReq);
  assert(unauthRes.status === 401 || unauthRes.status === 403, "Unauthenticated access rejected (401/403)");

  // 13.2 STAFF role request
  (global as any).__TEST_AUTH_USER__ = {
    userId: staffUser._id.toString(),
    role: "STAFF",
    email: staffUser.email,
  };
  const staffReq = new NextRequest("http://localhost:3000/api/crm/retention-rules");
  const staffRes = await getRulesRoute(staffReq);
  assert(staffRes.status === 403, `STAFF access strictly rejected with 403. Actual: ${staffRes.status}`);

  // 13.3 OWNER role request
  (global as any).__TEST_AUTH_USER__ = {
    userId: ownerUser._id.toString(),
    role: "OWNER",
    email: ownerUser.email,
  };
  const ownerReq = new NextRequest("http://localhost:3000/api/crm/retention-rules");
  const ownerRes = await getRulesRoute(ownerReq);
  assert(ownerRes.status === 200, "OWNER access permitted with 200 OK");
  console.log("  ✓ PASS: OWNER-only RBAC protection strictly enforced on retention routes");

  // -------------------------------------------------------------------------
  // TEST 14: Lease Expiry and Safe Crash Recovery Mechanism
  // -------------------------------------------------------------------------
  console.log("\n--- 14. Testing Lease Expiry & Crash Recovery Mechanism ---");
  const crashTestDate = new Date("2026-11-28T09:30:00.000Z");
  const crashDateStr = getKolkataDateString(crashTestDate);

  // Setup an eligible customer for crash test (completed appointment 30 days prior)
  const crashCustomer = await makeCustomer("crash");
  const crashStartAt = new Date(crashTestDate.getTime() - 30 * 24 * 60 * 60 * 1000);
  const crashEndAt = new Date(crashStartAt.getTime() + 60 * 60 * 1000);
  const crashDateStrAppt = getKolkataDateString(crashStartAt);
  await Appointment.create({
    bookingReference: `TUK-3D-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    customerId: crashCustomer._id,
    serviceId: testService._id,
    date: crashDateStrAppt,
    startTime: "11:00",
    endTime: "12:00",
    startAt: crashStartAt,
    endAt: crashEndAt,
    status: "COMPLETED",
    source: "ONLINE_BOOKING",
    price: 1500,
  });

  // 14.1 Active lease blocks another worker
  const activeLeaseClaim = await RetentionExecutionClaim.create({
    ruleId: testRule!._id,
    ruleType: testRule!.type,
    executionDate: crashDateStr,
    claimedAt: new Date(),
    claimedBy: "crashed_worker_original",
    leaseExpiresAt: new Date(Date.now() + 300000), // Active 5-min lease
    attempts: 1,
    status: "CLAIMED",
  });

  const activeWorkerEval = await evaluateSingleRetentionRule(testRule!, {
    evalDate: crashTestDate,
    workerId: "second_worker_attempt",
    force: true,
  });
  assert(activeWorkerEval.skipped === true, "Active lease strictly blocks concurrent worker");
  assert(
    Boolean(activeWorkerEval.skipReason?.includes("ACTIVE_LEASE_HELD_BY_")),
    `Skip reason records active lease. Got: ${activeWorkerEval.skipReason}`
  );
  console.log("  ✓ PASS: Active lease safely blocks concurrent workers while valid");

  // 14.2 Simulate worker crash: Expired lease + Partial campaign already in MongoDB
  const partialCampKey = `retention_${testRule!._id.toString()}_${crashDateStr}`;
  const preExistingCampaign = await WhatsAppCampaign.create({
    name: `[Retention] Pre-Crash Campaign - ${crashDateStr}`,
    type: "PROMOTIONAL",
    templateName: testRule!.templateName,
    templateParameters: testRule!.templateParameters,
    status: "SCHEDULED",
    isImmutable: true,
    scheduledFor: crashTestDate,
    targetCount: 1,
    eligibleCount: 1,
    excludedCount: 0,
    creationIdempotencyKey: partialCampKey,
    createdBy: ownerUser._id,
  });

  // Expire the lease to simulate process death 10 minutes ago
  activeLeaseClaim.leaseExpiresAt = new Date(Date.now() - 600000);
  await activeLeaseClaim.save();

  // Recovery worker executes evaluation
  const recoveryEval = await evaluateSingleRetentionRule(testRule!, {
    evalDate: crashTestDate,
    workerId: "recovery_worker_after_crash",
    force: true,
  });

  assert(recoveryEval.evaluated === true, "Recovery worker successfully evaluated crashed execution");
  assert(recoveryEval.campaignId === preExistingCampaign._id.toString(), "Recovery reused pre-existing campaign");

  // Verify exactly 1 campaign exists (zero duplicate creation)
  const totalCampaignsForDate = await WhatsAppCampaign.countDocuments({
    creationIdempotencyKey: partialCampKey,
  });
  assert(totalCampaignsForDate === 1, `Exactly 1 campaign exists for key. Actual: ${totalCampaignsForDate}`);

  // Verify recipient was inserted idempotently
  const recipientCount = await WhatsAppCampaignRecipient.countDocuments({
    campaignId: preExistingCampaign._id,
  });
  assert(recipientCount === 1, `Exactly 1 recipient inserted without duplication. Actual: ${recipientCount}`);

  // Verify claim updated to COMPLETED with incremented attempts
  const updatedClaim = await RetentionExecutionClaim.findById(activeLeaseClaim._id);
  assert(updatedClaim?.status === "COMPLETED", "Claim transitioned to COMPLETED after recovery");
  assert(updatedClaim?.attempts === 2, `Claim attempts incremented to 2. Actual: ${updatedClaim?.attempts}`);
  assert(updatedClaim?.claimedBy === "recovery_worker_after_crash", "ClaimedBy updated to recovery worker");
  console.log("  ✓ PASS: Expired lease safely recovered from crash: zero duplicate campaigns, zero duplicate recipients");

  console.log("\n================================================================================");
  console.log("   ALL MILESTONE 5 PHASE 3D RETENTION & WIN-BACK TESTS PASSED (100%)           ");
  console.log("================================================================================\n");

  process.exit(0);
}

runPhase3DTests().catch((err) => {
  console.error("\n[PHASE 3D TEST FAILED]:", err);
  process.exit(1);
});
