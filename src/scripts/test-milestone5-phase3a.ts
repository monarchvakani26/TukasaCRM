/**
 * Tukasa Salon CRM — Milestone 5 Phase 3A Test Suite
 *
 * Validates:
 * 1. Campaign creation and draft management.
 * 2. Template category validation (MARKETING templates only, parameter completeness).
 * 3. Campaign creation idempotency via creationIdempotencyKey.
 * 4. Saved segment selection and audience snapshot generation.
 * 5. Strict consent, cooldown, opt-out, and legacy/unknown exclusions from recipient queue.
 * 6. Audience snapshot immutability (modifying saved segment does NOT alter snapshot).
 * 7. Prevention of draft modifications after snapshot preparation (409 Conflict).
 * 8. Prevention of duplicate recipients via compound unique index.
 * 9. OWNER-only RBAC protection across all Phase 3A endpoints.
 * 10. Verification that ZERO WhatsApp messages were dispatched in Phase 3A.
 */

process.env.ALLOW_TEST_AUTH = "true";

import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { User } from "@/lib/db/models/User";
import { SavedAudienceSegment } from "@/lib/db/models/SavedAudienceSegment";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { WhatsAppMessageLog } from "@/lib/db/models/WhatsAppMessageLog";
import {
  createCampaignDraft,
  updateCampaignDraft,
  prepareCampaignSnapshot,
  deleteCampaignDraft,
} from "@/lib/campaigns/campaign-service";

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`  ✗ FAIL: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
  console.log(`  ✓ PASS: ${message}`);
}

async function runPhase3ATests() {
  console.log("\n=======================================================");
  console.log(" Tukasa Salon CRM — Milestone 5 Phase 3A Test Suite");
  console.log("=======================================================\n");

  await connectToDatabase();

  // Ensure database indexes are ready
  await Customer.init();
  await WhatsAppCampaign.init();
  await WhatsAppCampaignRecipient.init();
  await SavedAudienceSegment.init();

  const testSuffix = Date.now().toString().slice(-6);
  const makePhone = (prefix: string) => `${prefix}${testSuffix}`.slice(0, 10);

  // 1. Seed Authenticated Users
  let ownerUser = await User.findOne({ role: "OWNER" });
  if (!ownerUser) {
    ownerUser = await User.create({
      name: "Salon Owner M5P3",
      email: `owner_${testSuffix}@tukasa.test`,
      passwordHash: "HashedPassword123",
      role: "OWNER",
    });
  }

  let receptionistUser = await User.findOne({ role: "RECEPTIONIST" });
  if (!receptionistUser) {
    receptionistUser = await User.create({
      name: "Salon Receptionist M5P3",
      email: `recep_${testSuffix}@tukasa.test`,
      passwordHash: "HashedPassword123",
      role: "RECEPTIONIST",
    });
  }

  let staffUser = await User.findOne({ role: "STAFF" });
  if (!staffUser) {
    staffUser = await User.create({
      name: "Salon Stylist M5P3",
      email: `staff_${testSuffix}@tukasa.test`,
      passwordHash: "HashedPassword123",
      role: "STAFF",
    });
  }

  (global as any).__TEST_AUTH_USER__ = {
    userId: ownerUser._id.toString(),
    role: "OWNER",
    email: ownerUser.email,
  };

  const initialMessageLogCount = await WhatsAppMessageLog.countDocuments();

  // --------------------------------------------------------------------------
  // TEST 1: Template Validation & Category Gating
  // --------------------------------------------------------------------------
  console.log("--- 1. Testing Template Validation & Category Gating ---");

  // 1.1 Non-marketing template must be rejected
  let nonMarketingRejected = false;
  try {
    await createCampaignDraft({
      name: "Invalid Confirmation Campaign",
      templateName: "appointment_confirmation",
      templateParameters: { customerName: "Test", serviceName: "Haircut" },
      createdBy: ownerUser._id.toString(),
    });
  } catch (err: any) {
    if (err.message.includes("not an approved MARKETING template")) {
      nonMarketingRejected = true;
    }
  }
  assert(nonMarketingRejected, "Transactional template 'appointment_confirmation' rejected for campaign");

  // 1.2 Non-registered template must be rejected
  let unknownRejected = false;
  try {
    await createCampaignDraft({
      name: "Unknown Template Campaign",
      templateName: "unknown_fake_template",
      createdBy: ownerUser._id.toString(),
    });
  } catch (err: any) {
    if (err.message.includes("not an approved MARKETING template")) {
      unknownRejected = true;
    }
  }
  assert(unknownRejected, "Unregistered template name strictly rejected");

  // 1.3 Missing required parameters must be rejected
  let missingParamsRejected = false;
  try {
    await createCampaignDraft({
      name: "Incomplete Parameters Campaign",
      templateName: "promotional_offer",
      templateParameters: { offerTitle: "Summer Glow" }, // Missing discountText, validityDate
      createdBy: ownerUser._id.toString(),
    });
  } catch (err: any) {
    if (err.message.includes("Missing required parameter")) {
      missingParamsRejected = true;
    }
  }
  assert(missingParamsRejected, "Marketing template missing required parameters strictly rejected");

  // 1.4 Valid marketing template succeeds
  const validDraftResult = await createCampaignDraft({
    name: `Diwali Glow Special ${testSuffix}`,
    description: "Festive pampering discount",
    templateName: "promotional_offer",
    templateParameters: {
      offerTitle: "Festive Sparkle",
      discountText: "Flat 25% Off Luxury Keratin",
      validityDate: "30 Nov 2026",
    },
    createdBy: ownerUser._id.toString(),
  });
  assert(validDraftResult.campaign.status === "DRAFT", "New campaign successfully created in DRAFT status");
  assert(validDraftResult.campaign.isImmutable === false, "New campaign draft is initially not immutable");
  assert(
    validDraftResult.campaign.auditLog.some((e) => e.action === "CREATED"),
    "Campaign audit log records initial CREATED action"
  );

  // --------------------------------------------------------------------------
  // TEST 2: Campaign Creation Idempotency
  // --------------------------------------------------------------------------
  console.log("\n--- 2. Testing Campaign Creation Idempotency ---");

  const idempotencyKey = `idemp_camp_${testSuffix}`;
  const firstCamp = await createCampaignDraft({
    name: `Idempotent Campaign ${testSuffix}`,
    templateName: "weekend_spa_special",
    templateParameters: {
      packageName: "Weekend Bliss",
      priceText: "Rs. 2,999",
      weekendDates: "Nov 21-22",
    },
    creationIdempotencyKey: idempotencyKey,
    createdBy: ownerUser._id.toString(),
  });
  assert(firstCamp.isExisting === false, "First submission with idempotency key creates campaign");

  const secondCamp = await createCampaignDraft({
    name: `Duplicate Attempt ${testSuffix}`,
    templateName: "weekend_spa_special",
    templateParameters: {
      packageName: "Weekend Bliss",
      priceText: "Rs. 2,999",
      weekendDates: "Nov 21-22",
    },
    creationIdempotencyKey: idempotencyKey,
    createdBy: ownerUser._id.toString(),
  });
  assert(secondCamp.isExisting === true, "Repeated submission returns existing campaign without duplicating");
  assert(
    secondCamp.campaign._id.toString() === firstCamp.campaign._id.toString(),
    "Both idempotent requests resolve to the identical MongoDB document"
  );

  // --------------------------------------------------------------------------
  // TEST 3: Audience Snapshot Generation & Consent/Cooldown Exclusions
  // --------------------------------------------------------------------------
  console.log("\n--- 3. Testing Audience Snapshot Generation & Exclusions ---");

  // Seed 6 distinct customer test fixtures
  const p1 = makePhone("8101");
  const p2 = makePhone("8102");
  const p3 = makePhone("8103");
  const p4 = makePhone("8104");
  const p5 = makePhone("8105");
  const p6 = makePhone("8106");

  const now = new Date();
  const pastCooldown = new Date(now.getTime() - 86400000); // 1 day ago
  const activeCooldown = new Date(now.getTime() + 5 * 86400000); // 5 days in future

  // C1: Consented, Cooldown expired -> ELIGIBLE
  const c1 = await Customer.create({
    name: "Customer 1 Consented Eligible",
    phone: p1,
    whatsappConsent: "CONSENTED",
    whatsappConsentSource: "CRM_MANUAL",
    consentEvidence: { evidenceType: "WRITTEN_FORM", referenceId: `REF-${testSuffix}-1`, recordedBy: ownerUser._id },
    marketingCooldownUntil: pastCooldown,
    totalVisits: 5,
    tags: [`SnapTest_${testSuffix}`],
  });

  // C2: Consented, but on Active Cooldown -> EXCLUDED_COOLDOWN
  const c2 = await Customer.create({
    name: "Customer 2 Consented On Cooldown",
    phone: p2,
    whatsappConsent: "CONSENTED",
    whatsappConsentSource: "CRM_MANUAL",
    consentEvidence: { evidenceType: "WRITTEN_FORM", referenceId: `REF-${testSuffix}-2`, recordedBy: ownerUser._id },
    marketingCooldownUntil: activeCooldown,
    totalVisits: 3,
    tags: [`SnapTest_${testSuffix}`],
  });

  // C3: PENDING Consent -> EXCLUDED_PENDING
  const c3 = await Customer.create({
    name: "Customer 3 Pending",
    phone: p3,
    whatsappConsent: "PENDING",
    whatsappConsentSource: "IMPORT",
    totalVisits: 2,
    tags: [`SnapTest_${testSuffix}`],
  });

  // C4: OPTED_OUT -> EXCLUDED_OPTED_OUT
  const c4 = await Customer.create({
    name: "Customer 4 Opted Out",
    phone: p4,
    whatsappConsent: "OPTED_OUT",
    whatsappConsentSource: "WHATSAPP_INBOUND",
    totalVisits: 4,
    tags: [`SnapTest_${testSuffix}`],
  });

  // C5: Legacy null consent -> EXCLUDED_LEGACY
  const c5 = await Customer.create({
    name: "Customer 5 Legacy Null",
    phone: p5,
    whatsappConsent: null as any,
    totalVisits: 1,
    tags: [`SnapTest_${testSuffix}`],
  });

  // C6: Missing consent field -> EXCLUDED_LEGACY
  const c6 = await Customer.create({
    name: "Customer 6 Missing Field",
    phone: p6,
    totalVisits: 2,
    tags: [`SnapTest_${testSuffix}`],
  });
  await Customer.collection.updateOne({ _id: c6._id }, { $unset: { whatsappConsent: "" } });

  // Create a Saved Audience Segment targeting the test tag
  const savedSeg = await SavedAudienceSegment.create({
    name: `Snapshot Test Segment ${testSuffix}`,
    criteria: {
      tags: [`SnapTest_${testSuffix}`],
      consentStatus: "CONSENTED",
    },
    createdBy: ownerUser._id,
  });

  // Create Campaign referencing the Saved Segment
  const campaignWithSegment = await createCampaignDraft({
    name: `Snapshot Target Campaign ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: {
      offerTitle: "Exclusive VIP Perk",
      discountText: "20% off Spa Pedicure",
      validityDate: "25 Nov 2026",
    },
    audienceFilter: {
      segmentId: savedSeg._id.toString(),
    },
    createdBy: ownerUser._id.toString(),
  });

  assert(campaignWithSegment.breakdown.totalMatching === 6, "Total matching customers equals 6");
  assert(campaignWithSegment.breakdown.eligibleConsented === 1, "Only 1 customer (C1) is eligible consented");
  assert(campaignWithSegment.breakdown.excludedOnCooldown === 1, "1 customer (C2) is excluded on cooldown");
  assert(campaignWithSegment.breakdown.excludedPending === 1, "1 customer (C3) is excluded pending");
  assert(campaignWithSegment.breakdown.excludedOptedOut === 1, "1 customer (C4) is excluded opted-out");
  assert(campaignWithSegment.breakdown.excludedLegacyOrUnknown === 2, "2 customers (C5 & C6) are excluded legacy/unknown");

  // Prepare Audience Snapshot
  const snapResult = await prepareCampaignSnapshot(
    campaignWithSegment.campaign._id.toString(),
    ownerUser._id.toString()
  );

  assert(snapResult.recipientCount === 1, "Audience snapshot persisted exactly 1 eligible recipient");
  assert(snapResult.campaign.isImmutable === true, "Campaign marked isImmutable = true");
  assert(snapResult.campaign.status === "SCHEDULED", "Campaign status transitioned to SCHEDULED");
  assert(snapResult.campaign.targetCount === 6, "Campaign targetCount records total matching (6)");
  assert(snapResult.campaign.eligibleCount === 1, "Campaign eligibleCount records eligible snapshot (1)");
  assert(snapResult.campaign.excludedCount === 5, "Campaign excludedCount records total exclusions (5)");

  // Inspect persistent recipients in database
  const recipientsInDb = await WhatsAppCampaignRecipient.find({
    campaignId: campaignWithSegment.campaign._id,
  });
  assert(recipientsInDb.length === 1, "Exactly 1 recipient document created in MongoDB");
  assert(
    recipientsInDb[0].customerId.toString() === c1._id.toString(),
    "The recipient is strictly Customer 1 (C1)"
  );
  assert(
    recipientsInDb[0].recipientPhone === c1.phone,
    "Recipient phone matches Customer 1 phone number"
  );
  assert(
    recipientsInDb[0].status === "PENDING",
    "Recipient status is initialized to PENDING"
  );
  assert(
    recipientsInDb[0].idempotencyKey === `camp_${campaignWithSegment.campaign._id.toString()}_cust_${c1._id.toString()}`,
    "Recipient has deterministic idempotency key format"
  );

  // --------------------------------------------------------------------------
  // TEST 4: Audience Snapshot Immutability
  // --------------------------------------------------------------------------
  console.log("\n--- 4. Testing Audience Snapshot Immutability ---");

  // 4.1 Modify the underlying SavedAudienceSegment
  savedSeg.name = `Modified Segment Name After Snapshot ${testSuffix}`;
  savedSeg.criteria = {
    recency: "INACTIVE_90", // Completely different criteria!
    consentStatus: "CONSENTED",
  };
  await savedSeg.save();

  // 4.2 Also add another eligible customer matching the old tag
  const p7 = makePhone("8107");
  await Customer.create({
    name: "Late Added Customer",
    phone: p7,
    whatsappConsent: "CONSENTED",
    consentEvidence: { evidenceType: "WRITTEN_FORM", referenceId: `REF-${testSuffix}-7`, recordedBy: ownerUser._id },
    tags: [`SnapTest_${testSuffix}`],
  });

  // Verify that the campaign's prepared recipients did NOT change!
  const postChangeRecipients = await WhatsAppCampaignRecipient.find({
    campaignId: campaignWithSegment.campaign._id,
  });
  assert(
    postChangeRecipients.length === 1 && postChangeRecipients[0].customerId.toString() === c1._id.toString(),
    "Prepared campaign recipients remain strictly IMMUTABLE following segment and database updates"
  );

  // 4.3 Attempting to update a prepared/immutable campaign is rejected
  let editBlocked = false;
  try {
    await updateCampaignDraft(campaignWithSegment.campaign._id.toString(), {
      name: "Attempted Name Change On Immutable Campaign",
      updatedBy: ownerUser._id.toString(),
    });
  } catch (err: any) {
    if (err.message.includes("Campaign cannot be edited") || err.message.includes("immutable")) {
      editBlocked = true;
    }
  }
  assert(editBlocked, "updateCampaignDraft strictly rejects modifying prepared immutable campaign");

  // 4.4 Attempting to delete a prepared/immutable campaign is rejected
  let deleteBlocked = false;
  try {
    await deleteCampaignDraft(campaignWithSegment.campaign._id.toString());
  } catch (err: any) {
    if (err.message.includes("Cannot delete campaign") || err.message.includes("immutable")) {
      deleteBlocked = true;
    }
  }
  assert(deleteBlocked, "deleteCampaignDraft strictly rejects deleting prepared immutable campaign");

  // --------------------------------------------------------------------------
  // TEST 5: Snapshot Preparation Idempotency & Unique Targeting Index
  // --------------------------------------------------------------------------
  console.log("\n--- 5. Testing Snapshot Idempotency & Duplicate Prevention ---");

  // Re-calling prepareCampaignSnapshot on an already prepared campaign
  const secondSnap = await prepareCampaignSnapshot(
    campaignWithSegment.campaign._id.toString(),
    ownerUser._id.toString()
  );
  assert(secondSnap.alreadyPrepared === true, "Repeated snapshot preparation detects already prepared state");
  assert(secondSnap.recipientCount === 1, "Repeated snapshot preparation created ZERO duplicate recipients");

  // Verify compound unique index { campaignId: 1, customerId: 1 } at database level
  let duplicateIndexError = false;
  try {
    await WhatsAppCampaignRecipient.create({
      campaignId: campaignWithSegment.campaign._id,
      customerId: c1._id,
      recipientPhone: c1.phone,
      recipientName: c1.name,
      status: "PENDING",
      idempotencyKey: `manual_dup_test_${testSuffix}`,
    });
  } catch (dbErr: any) {
    if (dbErr.code === 11000) {
      duplicateIndexError = true;
    }
  }
  assert(duplicateIndexError, "MongoDB compound unique index { campaignId: 1, customerId: 1 } prevents duplicate recipient targeting");

  // --------------------------------------------------------------------------
  // TEST 6: OWNER-Only Authorization on Phase 3A API Routes
  // --------------------------------------------------------------------------
  console.log("\n--- 6. Testing OWNER-Only Authorization on Phase 3A Endpoints ---");

  const { GET: listCampaigns, POST: createCampaign } = await import(
    "@/app/api/crm/campaigns/route"
  );
  const { GET: getCampaign, PUT: updateCampaign, DELETE: deleteCampaign } = await import(
    "@/app/api/crm/campaigns/[id]/route"
  );
  const { POST: prepareCampaign } = await import(
    "@/app/api/crm/campaigns/[id]/prepare/route"
  );
  const { GET: listRecipients } = await import(
    "@/app/api/crm/campaigns/[id]/recipients/route"
  );

  // Create an editable draft campaign for route tests
  const routeDraft = await WhatsAppCampaign.create({
    name: `Route Test Draft ${testSuffix}`,
    templateName: "promotional_offer",
    templateParameters: { offerTitle: "T", discountText: "D", validityDate: "V" },
    status: "DRAFT",
    isImmutable: false,
    createdBy: ownerUser._id,
  });

  const endpointsToAudit = [
    { name: "GET /api/crm/campaigns", handler: () => listCampaigns({ url: "http://localhost/api/crm/campaigns" } as any) },
    { name: "POST /api/crm/campaigns", handler: () => createCampaign({ json: async () => ({ name: "T", templateName: "promotional_offer" }) } as any) },
    { name: "GET /api/crm/campaigns/[id]", handler: () => getCampaign({} as any, { params: { id: routeDraft._id.toString() } }) },
    { name: "PUT /api/crm/campaigns/[id]", handler: () => updateCampaign({ json: async () => ({ name: "Updated" }) } as any, { params: { id: routeDraft._id.toString() } }) },
    { name: "POST /api/crm/campaigns/[id]/prepare", handler: () => prepareCampaign({} as any, { params: { id: routeDraft._id.toString() } }) },
    { name: "GET /api/crm/campaigns/[id]/recipients", handler: () => listRecipients({ url: `http://localhost/api/crm/campaigns/${routeDraft._id}/recipients` } as any, { params: { id: routeDraft._id.toString() } }) },
    { name: "DELETE /api/crm/campaigns/[id]", handler: () => deleteCampaign({} as any, { params: { id: routeDraft._id.toString() } }) },
  ];

  for (const ep of endpointsToAudit) {
    // Unauthenticated
    (global as any).__TEST_AUTH_USER__ = null;
    const unauthRes = await ep.handler();
    assert(
      unauthRes.status === 401 || unauthRes.status === 403,
      `Unauthenticated access to ${ep.name} returns 401/403 (Actual: ${unauthRes.status})`
    );

    // RECEPTIONIST
    (global as any).__TEST_AUTH_USER__ = {
      userId: receptionistUser._id.toString(),
      role: "RECEPTIONIST",
      email: receptionistUser.email,
    };
    const recepRes = await ep.handler();
    assert(
      recepRes.status === 403,
      `RECEPTIONIST access to ${ep.name} strictly rejected with 403 Forbidden`
    );

    // STAFF
    (global as any).__TEST_AUTH_USER__ = {
      userId: staffUser._id.toString(),
      role: "STAFF",
      email: staffUser.email,
    };
    const staffRes = await ep.handler();
    assert(
      staffRes.status === 403,
      `STAFF access to ${ep.name} strictly rejected with 403 Forbidden`
    );
  }

  // Restore OWNER
  (global as any).__TEST_AUTH_USER__ = {
    userId: ownerUser._id.toString(),
    role: "OWNER",
    email: ownerUser.email,
  };

  // --------------------------------------------------------------------------
  // TEST 7: Zero Outbound Messages Dispatched in Phase 3A
  // --------------------------------------------------------------------------
  console.log("\n--- 7. Verifying Zero Outbound WhatsApp Dispatches in Phase 3A ---");

  const finalMessageLogCount = await WhatsAppMessageLog.countDocuments();
  assert(
    finalMessageLogCount === initialMessageLogCount,
    `Zero WhatsApp messages were dispatched in Phase 3A (Initial: ${initialMessageLogCount}, Final: ${finalMessageLogCount})`
  );

  console.log("\n=======================================================");
  console.log(" Phase 3A Test Results: ALL VERIFICATIONS PASSED");
  console.log("=======================================================\n");
}

runPhase3ATests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Test execution failed:", err);
    process.exit(1);
  });
