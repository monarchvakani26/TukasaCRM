import assert from "node:assert/strict";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { getFeatureConfig, isRealWhatsAppSendingAllowed } from "@/config/features";
import { Customer } from "@/lib/db/models/Customer";
import { CustomerConsent } from "@/lib/db/models/CustomerConsent";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { Appointment } from "@/lib/db/models/Appointment";
import { MembershipPlan } from "@/lib/db/models/MembershipPlan";
import { CustomerMembership } from "@/lib/db/models/CustomerMembership";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { WhatsAppMessageLog } from "@/lib/db/models/WhatsAppMessageLog";
import {
  calculateAudienceBreakdown,
  resolveExtendedAudienceFilterQuery,
} from "@/lib/segments/query-builder";
import {
  createCampaignDraft,
  approveAndPrepareCampaign,
  prepareCampaignSnapshot,
  pauseCampaign,
  resumeCampaign,
  cancelCampaign,
  getCampaignAnalytics,
} from "@/lib/campaigns/campaign-service";
import {
  processDueCampaignRecipients,
  simulateCampaignDeliveryUpdates,
} from "@/lib/campaigns/campaign-worker";

function uniquePhone(seed: number): string {
  const suffix = String(seed).padStart(8, "0").slice(-8);
  return `98${suffix}`;
}

async function getEligibleCustomerIds(filter: any): Promise<string[]> {
  const query = await resolveExtendedAudienceFilterQuery(filter);
  const now = new Date();
  const docs = await Customer.find({
    ...query,
    whatsappConsent: "CONSENTED",
    phone: /^\d{10}$/,
    status: { $nin: ["BLOCKED", "INACTIVE"] },
    $or: [
      { marketingCooldownUntil: { $exists: false } },
      { marketingCooldownUntil: null },
      { marketingCooldownUntil: { $lte: now } },
    ],
  })
    .select("_id")
    .lean();
  return docs.map((d) => d._id.toString());
}

async function runTests() {
  const runTag = `M4_TEST_${Date.now()}`;
  const testOwnerId = new mongoose.Types.ObjectId().toString();
  let passed = 0;
  let failed = 0;

  // Spy on globalThis.fetch to prove ZERO external requests to Meta Graph API
  const originalFetch = globalThis.fetch;
  const externalGraphCalls: string[] = [];
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = typeof input === "string" ? input : input?.url || String(input);
    if (url.includes("graph.facebook.com")) {
      externalGraphCalls.push(url);
      throw new Error(`FORBIDDEN_REAL_WHATSAPP_CALL: ${url}`);
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`FAIL: ${name}\n  -> ${err?.stack || err?.message || err}`);
      failed++;
    }
  }

  await connectToDatabase();

  const createdCustomerIds: mongoose.Types.ObjectId[] = [];
  const createdPlanIds: mongoose.Types.ObjectId[] = [];
  const createdMembershipIds: mongoose.Types.ObjectId[] = [];
  const createdCampaignIds: mongoose.Types.ObjectId[] = [];
  let createdServiceId: mongoose.Types.ObjectId | null = null;
  let createdStaffId: mongoose.Types.ObjectId | null = null;
  let createdApptId: mongoose.Types.ObjectId | null = null;

  try {
    // 1. Fail-closed simulation verification
    await test("1. Simulation mode fail-closed configuration check", async () => {
      const cfg = getFeatureConfig();
      assert.equal(cfg.isSimulationMode, true, "Expected isSimulationMode=true");
      assert.equal(cfg.whatsappRealSending, false, "Expected whatsappRealSending=false");
      assert.equal(cfg.whatsappCampaignsEnabled, true, "Expected whatsappCampaignsEnabled=true");
      assert.equal(isRealWhatsAppSendingAllowed(), false, "Real sending must be forbidden");
    });

    // Setup synthetic domain records
    const baseNum = Math.floor(Date.now() % 90000000) + 10000000;
    const targetBdayMonth = 5; // May

    const validConsentProps = {
      whatsappConsent: "CONSENTED" as const,
      whatsappConsentSource: "WEB_BOOKING" as const,
      whatsappConsentUpdatedAt: new Date(),
      consentEvidence: {
        evidenceType: "DIGITAL_CHECKBOX" as const,
        referenceId: `${runTag}_OPTIN_REF`,
        recordedBy: testOwnerId,
        recordedAt: new Date(),
      },
    };

    const [custA, custB, custC, custD, custF] = await Customer.create([
      {
        name: `${runTag}_Alice_Consented_ActiveMember`,
        phone: uniquePhone(baseNum + 1),
        email: `${runTag}_alice@example.test`,
        ...validConsentProps,
        emailConsent: "UNKNOWN",
        status: "ACTIVE",
        tags: [`${runTag}_VIP`],
        birthday: { day: 14, month: 5, year: 1994 },
        lastVisitAt: new Date(Date.now() - 3 * 86400000),
      },
      {
        name: `${runTag}_Bob_PendingConsent_ActiveMember`,
        phone: uniquePhone(baseNum + 2),
        whatsappConsent: "PENDING",
        emailConsent: "UNKNOWN",
        status: "ACTIVE",
        tags: [`${runTag}_VIP`],
      },
      {
        name: `${runTag}_Carol_ConsentLedgerOptOut_Expiring`,
        phone: uniquePhone(baseNum + 3),
        ...validConsentProps,
        status: "ACTIVE",
        tags: [`${runTag}_VIP`],
      },
      {
        name: `${runTag}_Dan_OptedOut`,
        phone: uniquePhone(baseNum + 4),
        whatsappConsent: "OPTED_OUT",
        status: "ACTIVE",
        tags: [`${runTag}_VIP`],
      },
      {
        name: `${runTag}_Frank_Consented_ExpiringMember`,
        phone: uniquePhone(baseNum + 6),
        ...validConsentProps,
        status: "ACTIVE",
        tags: [`${runTag}_VIP`, `${runTag}_EXPIRING`],
        lastVisitAt: new Date(Date.now() - 40 * 86400000),
      },
    ]);

    // Insert legacy malformed phone directly to verify segmentation + worker exclusion
    const eveInsert = await Customer.collection.insertOne({
      name: `${runTag}_Eve_InvalidPhone`,
      phone: "12345",
      ...validConsentProps,
      status: "ACTIVE",
      tags: [`${runTag}_VIP`],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const custE = { _id: eveInsert.insertedId };

    createdCustomerIds.push(custA._id, custB._id, custC._id, custD._id, custE._id, custF._id);

    // Explicitly create normalized CustomerConsent opt-out for Carol to verify ledger opt-out defense-in-depth
    await CustomerConsent.create({
      customerId: custC._id,
      phone: custC.phone,
      whatsapp: { status: "OPTED_OUT", source: "CRM_MANUAL", updatedAt: new Date(), notes: `${runTag}_ledger_opt_out` },
      emailChannel: { status: "UNKNOWN", source: "CRM_MANUAL", updatedAt: new Date() },
    });

    const service = await Service.create({
      name: `${runTag}_Keratin_Spa`,
      slug: `${runTag.toLowerCase()}-keratin-spa`,
      category: "HAIR_SPA",
      durationMinutes: 60,
      price: 2500,
      isActive: true,
    });
    createdServiceId = service._id;

    const staff = await Staff.create({
      name: `${runTag}_Stylist`,
      phone: uniquePhone(baseNum + 9),
      role: "STYLIST",
      isActive: true,
    });
    createdStaffId = staff._id;

    const appt = await Appointment.create({
      customerId: custA._id,
      serviceId: service._id,
      staffId: staff._id,
      bookingReference: `${runTag}_APT`,
      date: "2026-12-10",
      startTime: "10:00",
      endTime: "11:00",
      startAt: new Date("2026-12-10T04:30:00Z"),
      endAt: new Date("2026-12-10T05:30:00Z"),
      durationMinutes: 60,
      price: 2500,
      status: "COMPLETED",
      source: "WALK_IN",
    });
    createdApptId = appt._id;

    const plan = await MembershipPlan.create({
      name: `${runTag}_Gold_Plan`,
      code: `${runTag}_GOLD`,
      price: 4999,
      validityDays: 180,
      discountType: "PERCENTAGE",
      discountValue: 15,
      eligibilityMode: "ALL",
      isActive: true,
      createdBy: testOwnerId,
    });
    createdPlanIds.push(plan._id);

    const planSnapshot = {
      name: plan.name,
      code: plan.code,
      price: plan.price,
      validityDays: plan.validityDays,
      discountType: plan.discountType,
      discountValue: plan.discountValue,
      freeServices: [],
      monthlyBenefits: [],
      eligibilityMode: "ALL" as const,
      eligibleServiceIds: [],
      excludedServiceIds: [],
    };

    const now = new Date();
    const [memA, memB, memC, memF] = await CustomerMembership.create([
      {
        membershipNumber: `${runTag}-MEM-A`,
        customerId: custA._id,
        planId: plan._id,
        planSnapshot,
        purchaseAmount: plan.price,
        paymentStatus: "PAID",
        startDate: new Date(now.getTime() - 10 * 86400000),
        expiryDate: new Date(now.getTime() + 170 * 86400000),
        status: "ACTIVE",
        createdBy: testOwnerId,
      },
      {
        membershipNumber: `${runTag}-MEM-B`,
        customerId: custB._id, // Bob has PENDING consent — must stay excluded from campaigns!
        planId: plan._id,
        planSnapshot,
        purchaseAmount: plan.price,
        paymentStatus: "PAID",
        startDate: new Date(now.getTime() - 10 * 86400000),
        expiryDate: new Date(now.getTime() + 170 * 86400000),
        status: "ACTIVE",
        createdBy: testOwnerId,
      },
      {
        membershipNumber: `${runTag}-MEM-C`,
        customerId: custC._id, // Carol has CustomerConsent OPTED_OUT
        planId: plan._id,
        planSnapshot,
        purchaseAmount: plan.price,
        paymentStatus: "PAID",
        startDate: new Date(now.getTime() - 175 * 86400000),
        expiryDate: new Date(now.getTime() + 5 * 86400000),
        status: "ACTIVE",
        createdBy: testOwnerId,
      },
      {
        membershipNumber: `${runTag}-MEM-F`,
        customerId: custF._id, // Frank consented + expiring in 5 days
        planId: plan._id,
        planSnapshot,
        purchaseAmount: plan.price,
        paymentStatus: "PAID",
        startDate: new Date(now.getTime() - 175 * 86400000),
        expiryDate: new Date(now.getTime() + 5 * 86400000),
        status: "ACTIVE",
        createdBy: testOwnerId,
      },
    ]);
    createdMembershipIds.push(memA._id, memB._id, memC._id, memF._id);

    // 2. Audience eligibility & strict consent / membership / opt-out / invalid phone tests
    await test("2. Audience eligibility excludes non-consented members, opt-outs & invalid phones", async () => {
      const allBreakdown = await calculateAudienceBreakdown({
        audienceMode: "ALL_ELIGIBLE",
        tags: [`${runTag}_VIP`],
      });
      assert.equal(allBreakdown.totalMatching, 6);
      assert.equal(allBreakdown.excludedPending, 1, "Bob (PENDING) counted as excludedPending");
      assert.equal(allBreakdown.excludedOptedOut, 1, "Dan (OPTED_OUT) counted as excludedOptedOut");
      assert.equal(allBreakdown.excludedInvalidPhone, 1, "Eve (12345) excluded for invalid phone");
      assert.equal(allBreakdown.netDispatchable, 3, "Alice, Carol(until worker opt-out check), Frank match Customer-level filter");

      const allIds = await getEligibleCustomerIds({
        audienceMode: "ALL_ELIGIBLE",
        tags: [`${runTag}_VIP`],
      });
      assert(allIds.includes(custA._id.toString()), "Alice should be eligible");
      assert(allIds.includes(custF._id.toString()), "Frank should be eligible");
      assert(!allIds.includes(custB._id.toString()), "Bob (PENDING consent) must be excluded");
      assert(!allIds.includes(custD._id.toString()), "Dan (OPTED_OUT) must be excluded");
      assert(!allIds.includes(custE._id.toString()), "Eve (invalid phone) must be excluded");

      // ACTIVE_MEMBERS mode scoped to our test plan
      const activeIds = await getEligibleCustomerIds({
        audienceMode: "ACTIVE_MEMBERS",
        membershipPlanIds: [plan._id.toString()],
      });
      assert(activeIds.includes(custA._id.toString()), "Alice active consented member should match");
      assert(!activeIds.includes(custB._id.toString()), "Bob active member WITHOUT consent MUST be excluded");

      // EXPIRING_MEMBERS mode (within 10 days) scoped to our test plan
      const expIds = await getEligibleCustomerIds({
        audienceMode: "EXPIRING_MEMBERS",
        expiringWithinDays: 10,
        membershipPlanIds: [plan._id.toString()],
      });
      assert(expIds.includes(custF._id.toString()), "Frank (expiring in 5d) should match");
      assert(!expIds.includes(custA._id.toString()), "Alice (170d out) should not match 10d expiring");

      // CUSTOM multi-filter: birthdayMonth + serviceIds + lastVisitWithinDays + tags
      const customIds = await getEligibleCustomerIds({
        audienceMode: "CUSTOM",
        tags: [`${runTag}_VIP`],
        birthdayMonth: targetBdayMonth,
        serviceIds: [service._id.toString()],
        lastVisitWithinDays: 7,
      });
      assert.deepEqual(customIds, [custA._id.toString()], "Only Alice matches bday + service + 7d visit");
    });

    // 3. Mandatory final admin confirmation & idempotent creation/snapshotting
    await test("3. Mandatory admin approval & idempotent campaign creation + snapshotting", async () => {
      const idempKey = `${runTag}_CREATE_1`;
      const draftRes1 = await createCampaignDraft({
        name: `${runTag}_Campaign_Approval`,
        offerTitle: "Gold Spa 15% Off",
        offerDescription: "Exclusive offer",
        messageContent: "Hi {{customerName}}, enjoy 15% off.",
        campaignStartDate: new Date(),
        campaignEndDate: new Date(Date.now() + 7 * 86400000),
        audienceMode: "CUSTOM",
        templateName: "promotional_offer",
        templateParameters: {
          offerTitle: "Gold Spa 15% Off",
          discountText: "15% OFF",
          validityDate: "2026-12-31",
        },
        audienceFilter: {
          audienceMode: "CUSTOM",
          tags: [`${runTag}_VIP`],
          birthdayMonth: targetBdayMonth,
        },
        creationIdempotencyKey: idempKey,
        createdBy: testOwnerId,
      });
      createdCampaignIds.push(draftRes1.campaign._id);
      assert.equal(draftRes1.isExisting, false);

      const draftRes2 = await createCampaignDraft({
        name: `${runTag}_Campaign_Approval`,
        audienceMode: "CUSTOM",
        templateName: "promotional_offer",
        templateParameters: {
          offerTitle: "Gold Spa 15% Off",
          discountText: "15% OFF",
          validityDate: "2026-12-31",
        },
        audienceFilter: {
          audienceMode: "CUSTOM",
          tags: [`${runTag}_VIP`],
          birthdayMonth: targetBdayMonth,
        },
        creationIdempotencyKey: idempKey,
        createdBy: testOwnerId,
      });
      assert.equal(draftRes2.isExisting, true, "Duplicate creationIdempotencyKey must reuse draft");
      assert.equal(draftRes2.campaign._id.toString(), draftRes1.campaign._id.toString());

      // Reject without explicit admin confirmation
      await assert.rejects(
        () =>
          approveAndPrepareCampaign({
            campaignId: draftRes1.campaign._id.toString(),
            approvedBy: testOwnerId,
            confirmApproval: false,
          }),
        /ADMIN_CONFIRMATION_REQUIRED/
      );

      // Approve with explicit confirmation
      const prepared1 = await approveAndPrepareCampaign({
        campaignId: draftRes1.campaign._id.toString(),
        approvedBy: testOwnerId,
        confirmApproval: true,
        approvalNote: "Verified consent counts",
        launchNow: true,
      });
      assert.equal(prepared1.campaign.adminApproved, true);
      assert.equal(prepared1.campaign.isImmutable, true);
      assert.equal(prepared1.recipientCount, 1);

      // Calling prepareCampaignSnapshot again must stay idempotent (no duplicate recipients)
      const prepared2 = await prepareCampaignSnapshot(draftRes1.campaign._id.toString(), testOwnerId);
      assert.equal(prepared2.recipientCount, 1);
      const countInDb = await WhatsAppCampaignRecipient.countDocuments({
        campaignId: draftRes1.campaign._id,
      });
      assert.equal(countInDb, 1, "Idempotent snapshotting must not duplicate recipients");

      // Cancel draftRes1 so its active state won't collide with subsequent tests
      await cancelCampaign(draftRes1.campaign._id.toString(), testOwnerId, "Cleanup before next test");
    });

    // 4. Queue retry with exponential backoff + permanent failure + CustomerConsent opt-out skip
    await test("4. Worker CustomerConsent opt-out exclusion, backoff retry & permanent FAILED", async () => {
      const retryDraft = await createCampaignDraft({
        name: `${runTag}_Campaign_Retry`,
        audienceMode: "EXPIRING_MEMBERS",
        templateName: "promotional_offer",
        templateParameters: {
          offerTitle: "Renewal Bonus",
          discountText: "20% OFF",
          validityDate: "2026-12-31",
        },
        audienceFilter: {
          audienceMode: "EXPIRING_MEMBERS",
          expiringWithinDays: 10,
          membershipPlanIds: [plan._id.toString()],
        },
        createdBy: testOwnerId,
      });
      createdCampaignIds.push(retryDraft.campaign._id);

      await approveAndPrepareCampaign({
        campaignId: retryDraft.campaign._id.toString(),
        approvedBy: testOwnerId,
        confirmApproval: true,
        launchNow: true,
      });

      // Batch attempt 1: Carol (CustomerConsent OPTED_OUT) must be SKIPPED, Frank gets attempt 1 transient failure
      const res1 = await processDueCampaignRecipients({
        campaignId: retryDraft.campaign._id.toString(),
        batchSize: 5,
        simulateTransientFailureForTest: true,
      });
      assert.equal(res1.processed, 2);
      assert.equal(res1.skipped, 1, "Carol must be skipped due to CustomerConsent OPTED_OUT");

      const carolRec = await WhatsAppCampaignRecipient.findOne({
        campaignId: retryDraft.campaign._id,
        customerId: custC._id,
      });
      assert.equal(carolRec?.status, "SKIPPED");
      assert.equal(carolRec?.skipReason, "CUSTOMER_OPTED_OUT");

      let frankRec = await WhatsAppCampaignRecipient.findOne({
        campaignId: retryDraft.campaign._id,
        customerId: custF._id,
      });
      assert(frankRec, "Frank recipient must exist");
      assert.equal(frankRec.attempts, 1);
      assert.equal(frankRec.status, "PENDING");
      assert(
        frankRec.nextRetryAt && frankRec.nextRetryAt.getTime() > Date.now() + 15_000,
        "Expected ~30s exponential backoff on attempt 1"
      );

      // Running worker again immediately must respect nextRetryAt
      const earlyRun = await processDueCampaignRecipients({
        campaignId: retryDraft.campaign._id.toString(),
        batchSize: 5,
      });
      assert.equal(earlyRun.processed, 0, "Backoff window must prevent premature retry");

      // Fast-forward nextRetryAt -> Attempt 2 fails -> ~60s backoff
      await WhatsAppCampaignRecipient.updateOne(
        { _id: frankRec._id },
        { $set: { nextRetryAt: new Date(Date.now() - 1000) } }
      );
      await processDueCampaignRecipients({
        campaignId: retryDraft.campaign._id.toString(),
        batchSize: 5,
        simulateTransientFailureForTest: true,
      });
      frankRec = await WhatsAppCampaignRecipient.findById(frankRec._id);
      assert.equal(frankRec?.attempts, 2);
      assert.equal(frankRec?.status, "PENDING");
      assert(
        frankRec?.nextRetryAt && frankRec.nextRetryAt.getTime() > Date.now() + 45_000,
        "Expected ~60s exponential backoff on attempt 2"
      );

      // Fast-forward nextRetryAt -> Attempt 3 (maxAttempts=3) -> Permanent FAILED
      await WhatsAppCampaignRecipient.updateOne(
        { _id: frankRec!._id },
        { $set: { nextRetryAt: new Date(Date.now() - 1000) } }
      );
      const res3 = await processDueCampaignRecipients({
        campaignId: retryDraft.campaign._id.toString(),
        batchSize: 5,
        simulateTransientFailureForTest: true,
      });
      assert.equal(res3.failed, 1);
      frankRec = await WhatsAppCampaignRecipient.findById(frankRec!._id);
      assert.equal(frankRec?.attempts, 3);
      assert.equal(frankRec?.status, "FAILED");
    });

    // 5. Pause/resume, delivery simulation, analytics & cancellation
    await test("5. Pause, resume, delivery status simulation, analytics & cancellation", async () => {
      // Remove CustomerConsent OPTED_OUT for Carol just for clean count OR leave Carol as-is and test Alice+Frank!
      // Clear cooldowns for custA & custF before fresh simulation campaign
      await Customer.updateMany(
        { _id: { $in: [custA._id, custF._id] } },
        { $unset: { marketingCooldownUntil: "" } }
      );

      const simDraft = await createCampaignDraft({
        name: `${runTag}_Campaign_FullSim`,
        audienceMode: "ALL_ELIGIBLE",
        rateLimitPerSecond: 10,
        templateName: "promotional_offer",
        templateParameters: {
          offerTitle: "Festival Glow",
          discountText: "15% OFF",
          validityDate: "2026-12-31",
        },
        audienceFilter: {
          audienceMode: "ALL_ELIGIBLE",
          tags: [`${runTag}_VIP`],
        },
        createdBy: testOwnerId,
      });
      createdCampaignIds.push(simDraft.campaign._id);

      await approveAndPrepareCampaign({
        campaignId: simDraft.campaign._id.toString(),
        approvedBy: testOwnerId,
        confirmApproval: true,
        launchNow: true,
      });

      // Remove Carol recipient from this specific sim campaign so deterministic 2-send pause/resume check targets Alice + Frank cleanly
      await WhatsAppCampaignRecipient.deleteOne({
        campaignId: simDraft.campaign._id,
        customerId: custC._id,
      });

      // Dispatch 1 of 2 recipients
      const firstBatch = await processDueCampaignRecipients({
        campaignId: simDraft.campaign._id.toString(),
        maxDispatches: 1,
      });
      assert.equal(firstBatch.succeeded, 1);

      // Pause campaign; worker must send 0 while paused
      await pauseCampaign(simDraft.campaign._id.toString(), testOwnerId, "Testing pause");
      const whilePaused = await processDueCampaignRecipients({
        campaignId: simDraft.campaign._id.toString(),
        maxDispatches: 5,
      });
      assert.equal(whilePaused.processed, 0, "Paused campaign must not process recipients");

      // Resume campaign; second recipient gets dispatched via simulation provider
      await resumeCampaign(simDraft.campaign._id.toString(), testOwnerId);
      const secondBatch = await processDueCampaignRecipients({
        campaignId: simDraft.campaign._id.toString(),
        maxDispatches: 5,
      });
      assert.equal(secondBatch.succeeded, 1);

      const sentRecs = await WhatsAppCampaignRecipient.find({ campaignId: simDraft.campaign._id });
      assert.equal(sentRecs.length, 2);
      for (const r of sentRecs) {
        assert.equal(r.status, "SENT");
        assert(r.metaMessageId?.startsWith("wamid.sim_"), "Expected simulated Meta message ID");
      }

      // Simulate delivery + read webhooks
      const deliv1 = await simulateCampaignDeliveryUpdates(simDraft.campaign._id.toString());
      assert.equal(deliv1.deliveredUpdated, 2);
      const deliv2 = await simulateCampaignDeliveryUpdates(simDraft.campaign._id.toString());
      assert.equal(deliv2.readUpdated, 2);

      const analytics = await getCampaignAnalytics(simDraft.campaign._id.toString());
      assert.equal(analytics.sentCount, 2);
      assert.equal(analytics.deliveredCount, 2);
      assert.equal(analytics.readCount, 2);
      assert.equal(analytics.deliveryRate, 100);
      assert.equal(analytics.readRate, 100);

      // Cancellation test on a separate campaign
      const cancelDraft = await createCampaignDraft({
        name: `${runTag}_Campaign_Cancel`,
        audienceMode: "ALL_ELIGIBLE",
        templateName: "promotional_offer",
        templateParameters: {
          offerTitle: "Cancelled Offer",
          discountText: "10% OFF",
          validityDate: "2026-12-31",
        },
        audienceFilter: {
          audienceMode: "ALL_ELIGIBLE",
          tags: [`${runTag}_VIP`],
        },
        createdBy: testOwnerId,
      });
      createdCampaignIds.push(cancelDraft.campaign._id);
      await approveAndPrepareCampaign({
        campaignId: cancelDraft.campaign._id.toString(),
        approvedBy: testOwnerId,
        confirmApproval: true,
        launchNow: true,
      });
      const cancelled = await cancelCampaign(cancelDraft.campaign._id.toString(), testOwnerId, "Test cancel");
      assert.equal(cancelled.status, "CANCELLED");

      const afterCancel = await processDueCampaignRecipients({
        campaignId: cancelDraft.campaign._id.toString(),
        maxDispatches: 5,
      });
      assert.equal(afterCancel.processed, 0, "Cancelled campaign must never dispatch");
    });

    await test("6. Zero external HTTP requests made to Meta Graph API", async () => {
      assert.equal(
        externalGraphCalls.length,
        0,
        `Expected 0 graph.facebook.com requests, saw: ${externalGraphCalls.join(", ")}`
      );
    });
  } finally {
    globalThis.fetch = originalFetch;

    // Clean up all synthetic test data so local dev DB stays clean
    await WhatsAppMessageLog.deleteMany({
      customerId: { $in: createdCustomerIds },
    });
    await WhatsAppCampaignRecipient.deleteMany({
      campaignId: { $in: createdCampaignIds },
    });
    await WhatsAppCampaign.deleteMany({
      _id: { $in: createdCampaignIds },
    });
    await CustomerMembership.deleteMany({
      _id: { $in: createdMembershipIds },
    });
    await MembershipPlan.deleteMany({
      _id: { $in: createdPlanIds },
    });
    if (createdApptId) await Appointment.deleteMany({ _id: createdApptId });
    if (createdServiceId) await Service.deleteMany({ _id: createdServiceId });
    if (createdStaffId) await Staff.deleteMany({ _id: createdStaffId });
    await CustomerConsent.deleteMany({ customerId: { $in: createdCustomerIds } });
    await Customer.deleteMany({ _id: { $in: createdCustomerIds } });

    await mongoose.disconnect();
  }

  console.log(`\nModule 4 Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Fatal error in Module 4 tests:", err);
  process.exit(1);
});
