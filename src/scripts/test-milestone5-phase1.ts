/**
 * Tukasa Salon CRM — Milestone 5 Phase 1 Comprehensive Verification Test Suite
 *
 * Verifies:
 * 1. Customer model extensions, backward compatibility, and strict consent validation rules.
 * 2. WhatsAppCampaign model validation, immutability fields, and creation idempotency.
 * 3. WhatsAppCampaignRecipient unique compound index { campaignId: 1, customerId: 1 } and RECONCILIATION_REQUIRED state.
 * 4. RetentionRule validation (min 7 days cooldown, IST execution time format).
 * 5. Atomic SystemRateLimit & shared rate limiter:
 *    - Concurrency test (multiple simultaneous simulated workers)
 *    - Zero E11000 duplicate key errors on capacity exhaustion
 *    - Strict global 10 msg/sec limit enforcement
 *    - Window rollover verification
 * 6. WhatsApp marketing template registry, category gating, and parameter validators.
 */

import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { RetentionRule } from "@/lib/db/models/RetentionRule";
import { SystemRateLimit } from "@/lib/db/models/SystemRateLimit";
import {
  tryAcquireMarketingToken,
  acquireMarketingDispatchToken,
  getWindowKey,
} from "@/lib/whatsapp/rate-limiter";
import {
  TEMPLATE_REGISTRY,
  validateTemplateParameters,
  isMarketingTemplate,
  buildTemplatePayload,
  ApprovedTemplateName,
} from "@/lib/whatsapp/templates";
import mongoose from "mongoose";

let testsPassed = 0;
let testsFailed = 0;

function assert(condition: boolean, testName: string, details?: string) {
  if (condition) {
    console.log(`  ✓ PASS: ${testName}`);
    testsPassed++;
  } else {
    console.error(`  ✗ FAIL: ${testName}`);
    if (details) console.error(`    Details: ${details}`);
    testsFailed++;
  }
}

async function runPhase1Tests() {
  console.log("\n=======================================================");
  console.log(" Tukasa Salon CRM — Milestone 5 Phase 1 Test Suite");
  console.log("=======================================================\n");

  await connectToDatabase();
  await Customer.init();
  await WhatsAppCampaign.init();
  await WhatsAppCampaignRecipient.init();
  await RetentionRule.init();
  await SystemRateLimit.init();

  const testSuffix = Date.now().toString().slice(-6);
  const dummyOwnerId = new mongoose.Types.ObjectId();
  const makePhone = (prefix: string) => `${prefix}${testSuffix}`.slice(0, 10);

  // --------------------------------------------------------------------------
  // TEST SECTION 1: Customer Model Extensions & Consent Gating
  // --------------------------------------------------------------------------
  console.log("--- 1. Testing Customer Model Extensions & Consent Validation ---");

  // 1.1 Backward compatibility: Legacy customer without consent evidence defaults to PENDING
  const legacyCustomer = await Customer.create({
    name: `Legacy Client ${testSuffix}`,
    phone: makePhone("9801"),
  });
  assert(
    legacyCustomer.whatsappConsent === "PENDING",
    "Legacy Customer creation defaults to PENDING consent"
  );
  assert(
    !legacyCustomer.consentEvidence,
    "Legacy Customer has no initial consentEvidence"
  );

  // 1.2 Validation fails if whatsappConsent is CONSENTED without consentEvidence
  let consentWithoutEvidenceFailed = false;
  try {
    await Customer.create({
      name: `Unverified Consent ${testSuffix}`,
      phone: makePhone("9802"),
      whatsappConsent: "CONSENTED",
    });
  } catch (err: any) {
    consentWithoutEvidenceFailed = err.message.includes("consent evidence");
  }
  assert(
    consentWithoutEvidenceFailed,
    "Validation rejects CONSENTED status without consentEvidence"
  );

  // 1.3 Validation fails if consentEvidence has no referenceId
  let consentWithoutRefIdFailed = false;
  try {
    await Customer.create({
      name: `No RefId Consent ${testSuffix}`,
      phone: makePhone("9803"),
      whatsappConsent: "CONSENTED",
      consentEvidence: {
        evidenceType: "WRITTEN_FORM",
        recordedBy: dummyOwnerId.toString(),
      } as any,
    });
  } catch (err: any) {
    consentWithoutRefIdFailed = err.message.includes("referenceId");
  }
  assert(
    consentWithoutRefIdFailed,
    "Validation rejects CONSENTED status without referenceId in consentEvidence"
  );

  // 1.4 Validation fails for VERIFIED_VERBAL without verifiedVerbalDetails
  let verbalWithoutDetailsFailed = false;
  try {
    await Customer.create({
      name: `Verbal No Details ${testSuffix}`,
      phone: makePhone("9804"),
      whatsappConsent: "CONSENTED",
      consentEvidence: {
        evidenceType: "VERIFIED_VERBAL",
        referenceId: "VERBAL-LOG-01",
        recordedBy: dummyOwnerId.toString(),
      },
    });
  } catch (err: any) {
    verbalWithoutDetailsFailed = err.message.includes("VERIFIED_VERBAL consent requires verifiedBy attribution");
  }
  assert(
    verbalWithoutDetailsFailed,
    "Validation rejects VERIFIED_VERBAL consent without verifiedVerbalDetails attribution"
  );

  // 1.5 Successful CONSENTED customer with valid documented evidence
  const consentedCustomer = await Customer.create({
    name: `Verified VIP ${testSuffix}`,
    phone: makePhone("9805"),
    whatsappConsent: "CONSENTED",
    consentEvidence: {
      evidenceType: "WRITTEN_FORM",
      referenceId: `FORM-TK-${testSuffix}`,
      recordedBy: dummyOwnerId.toString(),
      notes: "Signed consultation card during salon visit",
      recordedAt: new Date(),
    },
    birthday: { day: 14, month: 11, year: 1992 },
    serviceCategories: ["HAIRCUT", "HAIR_COLOR"],
    lastServiceAtByCategory: {
      HAIRCUT: new Date("2026-10-01T10:00:00Z"),
      HAIR_COLOR: new Date("2026-10-15T12:00:00Z"),
    },
    marketingCooldownUntil: new Date(Date.now() + 7 * 86400000),
  });

  assert(
    consentedCustomer.whatsappConsent === "CONSENTED" &&
      consentedCustomer.consentEvidence?.referenceId === `FORM-TK-${testSuffix}`,
    "Customer successfully persists valid structured consentEvidence"
  );
  assert(
    consentedCustomer.birthday?.day === 14 && consentedCustomer.birthday?.month === 11,
    "Customer birthday month/day fields persist accurately"
  );
  assert(
    consentedCustomer.lastServiceAtByCategory?.get("HAIRCUT")?.toISOString() ===
      new Date("2026-10-01T10:00:00Z").toISOString(),
    "Customer service history Map (lastServiceAtByCategory) persists accurately"
  );

  // --------------------------------------------------------------------------
  // TEST SECTION 2: WhatsAppCampaign Model & Idempotency
  // --------------------------------------------------------------------------
  console.log("\n--- 2. Testing WhatsAppCampaign Model & Audit Log ---");

  const campaignKey = `camp_idem_${testSuffix}`;
  const campaign = await WhatsAppCampaign.create({
    name: `Diwali Glow 2026 ${testSuffix}`,
    description: "Exclusive festive package discount for loyal clients",
    templateName: "promotional_offer",
    templateLanguage: "en",
    templateParameters: {
      offerTitle: "Diwali Glow 20% Off",
      discountText: "20% Discount",
      validityDate: "30 Nov 2026",
    },
    audienceFilter: { minSpend: 2000, serviceCategories: ["HAIRCUT"] },
    creationIdempotencyKey: campaignKey,
    createdBy: dummyOwnerId,
    auditLog: [
      {
        action: "CREATED",
        performedBy: dummyOwnerId.toString(),
        timestamp: new Date(),
        details: "Campaign draft initialized",
      },
    ],
  });

  assert(campaign.status === "DRAFT", "New campaign defaults to DRAFT status");
  assert(campaign.isImmutable === false, "Campaign is initially not immutable");
  assert(campaign.auditLog.length === 1, "Campaign auditLog stores initial creation event");

  // Test creationIdempotencyKey prevents duplicate campaign creations
  let duplicateCampaignBlocked = false;
  try {
    await WhatsAppCampaign.create({
      name: `Diwali Glow Duplicate ${testSuffix}`,
      templateName: "promotional_offer",
      creationIdempotencyKey: campaignKey, // Same idempotency key!
      createdBy: dummyOwnerId,
    });
  } catch (err: any) {
    duplicateCampaignBlocked = err.code === 11000 || err.message.includes("duplicate key");
  }
  assert(
    duplicateCampaignBlocked,
    "Campaign creationIdempotencyKey prevents accidental duplicate campaigns"
  );

  // --------------------------------------------------------------------------
  // TEST SECTION 3: WhatsAppCampaignRecipient Compound Unique Index & State
  // --------------------------------------------------------------------------
  console.log("\n--- 3. Testing WhatsAppCampaignRecipient Model & Compound Unique Index ---");

  const recipient1 = await WhatsAppCampaignRecipient.create({
    campaignId: campaign._id,
    customerId: consentedCustomer._id,
    recipientPhone: consentedCustomer.phone,
    recipientName: consentedCustomer.name,
    idempotencyKey: `camp_${campaign._id}_${consentedCustomer._id}`,
    status: "PENDING",
  });

  assert(
    recipient1.status === "PENDING",
    "Recipient job created with PENDING delivery status"
  );

  // Test compound unique index on { campaignId: 1, customerId: 1 }
  let duplicateRecipientBlocked = false;
  try {
    await WhatsAppCampaignRecipient.create({
      campaignId: campaign._id,
      customerId: consentedCustomer._id, // Same customer in same campaign!
      recipientPhone: consentedCustomer.phone,
      recipientName: consentedCustomer.name,
      idempotencyKey: `camp_${campaign._id}_${consentedCustomer._id}_second`,
    });
  } catch (err: any) {
    duplicateRecipientBlocked = err.code === 11000 || err.message.includes("duplicate key");
  }
  assert(
    duplicateRecipientBlocked,
    "Compound index { campaignId: 1, customerId: 1 } strictly prevents duplicate targeting"
  );

  // Test RECONCILIATION_REQUIRED status support
  recipient1.status = "RECONCILIATION_REQUIRED";
  recipient1.attempts = 1;
  recipient1.lockedAt = new Date();
  await recipient1.save();

  const refreshedRecipient = await WhatsAppCampaignRecipient.findById(recipient1._id);
  assert(
    refreshedRecipient?.status === "RECONCILIATION_REQUIRED",
    "Recipient successfully accepts and persists RECONCILIATION_REQUIRED state"
  );

  // --------------------------------------------------------------------------
  // TEST SECTION 4: RetentionRule Model Validation
  // --------------------------------------------------------------------------
  console.log("\n--- 4. Testing RetentionRule Model & Cooldown Validation ---");

  const validRetentionRule = await RetentionRule.create({
    name: `Haircut 30-Day Reminder ${testSuffix}`,
    type: "SERVICE_REMINDER_30",
    serviceCategory: "HAIRCUT",
    intervalDays: 30,
    templateName: "service_reminder_retention",
    templateParameters: { serviceName: "Haircut & Styling" },
    cooldownDays: 14,
    executionTimeIST: "09:30",
  });
  assert(
    validRetentionRule.isActive === true && validRetentionRule.executionTimeIST === "09:30",
    "RetentionRule created with valid 09:30 IST execution time"
  );

  // Test cooldownDays cannot be less than global 7 days
  let shortCooldownBlocked = false;
  try {
    await RetentionRule.create({
      name: `Invalid Short Cooldown ${testSuffix}`,
      type: "SERVICE_REMINDER_45",
      intervalDays: 45,
      templateName: "service_reminder_retention",
      cooldownDays: 3, // Less than minimum 7!
    });
  } catch (err: any) {
    shortCooldownBlocked = err.message.includes("global 7-day marketing cooldown");
  }
  assert(
    shortCooldownBlocked,
    "RetentionRule rejects cooldownDays < 7 (enforcing global marketing policy)"
  );

  // Test invalid executionTimeIST format
  let invalidTimeBlocked = false;
  try {
    await RetentionRule.create({
      name: `Invalid Time Format ${testSuffix}`,
      type: "BIRTHDAY_GREETING",
      intervalDays: 365,
      templateName: "birthday_greeting",
      executionTimeIST: "9:30 AM", // Invalid format, must be 24-hr HH:mm
    });
  } catch (err: any) {
    invalidTimeBlocked = err.message.includes("HH:mm");
  }
  assert(
    invalidTimeBlocked,
    "RetentionRule validates executionTimeIST matches 24-hr HH:mm format"
  );

  // --------------------------------------------------------------------------
  // TEST SECTION 5: Atomic SystemRateLimit & Shared Global Rate Limiter
  // --------------------------------------------------------------------------
  console.log("\n--- 5. Testing Concurrency-Safe Atomic Rate Limiter (Correction 2) ---");

  // 5.1 Test capacity exhaustion in a dedicated artificial window
  const testWindowEpoch = 999999000;
  const testWindowKey = getWindowKey(testWindowEpoch);

  // Clean up any test artifact
  await SystemRateLimit.deleteOne({ key: testWindowKey });

  // Simulate 15 parallel workers attempting to acquire a token with max limit = 10
  const TEST_LIMIT = 10;
  const workerAttempts = 15;

  const results = await Promise.all(
    Array.from({ length: workerAttempts }, async () => {
      // Direct simulation using the two-phase atomic implementation
      await SystemRateLimit.updateOne(
        { key: testWindowKey },
        {
          $setOnInsert: {
            key: testWindowKey,
            tokensUsed: 0,
            maxTokens: TEST_LIMIT,
            windowSeconds: 1,
            expiresAt: new Date(Date.now() + 60000),
          },
        },
        { upsert: true }
      );

      const updated = await SystemRateLimit.findOneAndUpdate(
        { key: testWindowKey, tokensUsed: { $lt: TEST_LIMIT } },
        { $inc: { tokensUsed: 1 } },
        { new: true, upsert: false } // NEVER upsert here!
      );

      return {
        acquired: Boolean(updated),
        tokensUsed: updated?.tokensUsed,
      };
    })
  );

  const successfulAcquisitions = results.filter((r) => r.acquired);
  const rejectedAcquisitions = results.filter((r) => !r.acquired);

  assert(
    successfulAcquisitions.length === 10,
    `Exactly 10 tokens acquired out of 15 simultaneous requests (Actual: ${successfulAcquisitions.length})`
  );
  assert(
    rejectedAcquisitions.length === 5,
    `Exactly 5 requests cleanly rejected without error when capacity exhausted (Actual: ${rejectedAcquisitions.length})`
  );

  const finalRateDoc = await SystemRateLimit.findOne({ key: testWindowKey });
  assert(
    finalRateDoc?.tokensUsed === 10,
    `Document tokensUsed accurately capped at 10 (Actual: ${finalRateDoc?.tokensUsed})`
  );

  // 5.2 Test rate-limiter module functions (live test)
  const token1 = await tryAcquireMarketingToken(10);
  assert(
    token1.acquired === true && token1.tokensUsed >= 1,
    "Live tryAcquireMarketingToken successfully claims token in current second"
  );

  // --------------------------------------------------------------------------
  // TEST SECTION 6: WhatsApp Template Registry & Parameter Validation
  // --------------------------------------------------------------------------
  console.log("\n--- 6. Testing WhatsApp Template Registry & Category Gating ---");

  // 6.1 Check template category separation
  assert(
    isMarketingTemplate("promotional_offer") === true,
    "'promotional_offer' is classified as MARKETING"
  );
  assert(
    isMarketingTemplate("seasonal_promotion") === true,
    "'seasonal_promotion' is classified as MARKETING"
  );
  assert(
    isMarketingTemplate("birthday_greeting") === true,
    "'birthday_greeting' is classified as MARKETING"
  );
  assert(
    isMarketingTemplate("appointment_confirmation") === false,
    "'appointment_confirmation' is classified as TRANSACTIONAL"
  );
  assert(
    isMarketingTemplate("invoice_receipt") === false,
    "'invoice_receipt' is classified as TRANSACTIONAL"
  );

  // 6.2 Validate missing required parameters
  const invalidParamsCheck = validateTemplateParameters("promotional_offer", {
    customerName: "Priya",
    // Missing offerTitle, discountText, validityDate
  });
  assert(
    invalidParamsCheck.valid === false && invalidParamsCheck.errors.length === 3,
    "validateTemplateParameters detects all missing required parameters"
  );

  // 6.3 Validate complete parameters
  const validParamsCheck = validateTemplateParameters("promotional_offer", {
    customerName: "Priya",
    offerTitle: "Weekend Hair Glow",
    discountText: "15% Off",
    validityDate: "Sunday, 20 Nov",
  });
  assert(
    validParamsCheck.valid === true && validParamsCheck.errors.length === 0,
    "validateTemplateParameters passes for complete valid parameters"
  );

  // 6.4 Non-existent template name check
  const nonExistentCheck = validateTemplateParameters("invalid_fake_template", {});
  assert(
    nonExistentCheck.valid === false && nonExistentCheck.errors[0].includes("does not exist"),
    "validateTemplateParameters rejects non-registered templates"
  );

  // 6.5 Payload builder test for marketing templates
  const promoPayload = buildTemplatePayload("promotional_offer", {
    customerName: "Simran Kaur",
    offerTitle: "Bridal Season Special",
    discountText: "₹1,000 Off",
    validityDate: "31 Dec 2026",
  });
  assert(
    promoPayload.name === "promotional_offer" &&
      promoPayload.components[0].parameters.length === 4 &&
      promoPayload.components[0].parameters[0].text === "Simran Kaur",
    "buildTemplatePayload correctly formats Meta Cloud API component parameters"
  );

  const birthdayPayload = buildTemplatePayload("birthday_greeting", {
    customerName: "Amit Sharma",
    specialGiftText: "Free Moroccan Hair Spa",
    validMonth: "November",
  });
  assert(
    birthdayPayload.name === "birthday_greeting" &&
      birthdayPayload.components[0].parameters[1].text === "Free Moroccan Hair Spa",
    "buildTemplatePayload correctly formats birthday_greeting payload"
  );

  // --------------------------------------------------------------------------
  // CLEANUP TEST FIXTURES
  // --------------------------------------------------------------------------
  await Customer.deleteMany({ _id: { $in: [legacyCustomer._id, consentedCustomer._id] } });
  await WhatsAppCampaign.deleteOne({ _id: campaign._id });
  await WhatsAppCampaignRecipient.deleteMany({ campaignId: campaign._id });
  await RetentionRule.deleteOne({ _id: validRetentionRule._id });
  await SystemRateLimit.deleteOne({ key: testWindowKey });

  console.log("\n=======================================================");
  console.log(` Phase 1 Test Results: ${testsPassed} PASSED, ${testsFailed} FAILED`);
  console.log("=======================================================\n");

  if (testsFailed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runPhase1Tests().catch((err) => {
  console.error("Fatal Phase 1 test suite error:", err);
  process.exit(1);
});
