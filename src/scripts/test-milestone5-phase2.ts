/**
 * Tukasa Salon CRM — Milestone 5 Phase 2 Comprehensive Verification Test Suite
 *
 * Verifies:
 * 1. CSV Parser & Row Validation (RFC 4180 quotes, headers, 5000 row limits).
 * 2. Contact Import API (POST /api/crm/customers/import):
 *    - Preview mode produces zero database writes.
 *    - SKIP policy leaves existing customers completely untouched.
 *    - UPDATE policy updates non-consent profile fields, strictly preserving OPTED_OUT / CONSENTED.
 *    - Newly imported contacts ALWAYS default to PENDING.
 *    - Zero consent inference from CSV.
 *    - Malformed phone numbers & intra-file duplicate detection.
 * 3. Consent Management API (POST /api/crm/customers/[id]/consent):
 *    - OWNER-only authorization.
 *    - Mandatory referenceId and evidenceType.
 *    - VERIFIED_VERBAL validation.
 *    - OPTED_OUT preservation and recording.
 * 4. Audience Segmentation Engine (/api/crm/segments & /preview):
 *    - Malicious operator injection rejection ($where, $gt, etc.).
 *    - Accurate mathematical breakdown (eligibleConsented, excludedPending, excludedOptedOut, onCooldown).
 *    - SavedAudienceSegment CRUD operations.
 */

process.env.ALLOW_TEST_AUTH = "true";

import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { User } from "@/lib/db/models/User";
import { SavedAudienceSegment } from "@/lib/db/models/SavedAudienceSegment";
import { parseCsvText } from "@/lib/csv-parser";
import {
  validateAndSanitizeAudienceFilter,
  calculateAudienceBreakdown,
} from "@/lib/segments/query-builder";
import bcrypt from "bcryptjs";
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

async function runPhase2Tests() {
  console.log("\n=======================================================");
  console.log(" Tukasa Salon CRM — Milestone 5 Phase 2 Test Suite");
  console.log("=======================================================\n");

  await connectToDatabase();
  await Customer.init();
  await SavedAudienceSegment.init();

  const testSuffix = Date.now().toString().slice(-6);
  const makePhone = (prefix: string) => `${prefix}${testSuffix}`.slice(0, 10);

  // Setup test users for RBAC testing
  const passwordHash = await bcrypt.hash("TestPass@123", 10);
  const ownerUser = await User.create({
    name: `Owner ${testSuffix}`,
    email: `owner_${testSuffix}@tukasa.test`,
    passwordHash,
    role: "OWNER",
    status: "ACTIVE",
  });

  const staffUser = await User.create({
    name: `Staff ${testSuffix}`,
    email: `staff_${testSuffix}@tukasa.test`,
    passwordHash,
    role: "STAFF",
    status: "ACTIVE",
  });

  // --------------------------------------------------------------------------
  // TEST SECTION 1: CSV Parser & Header Mapping
  // --------------------------------------------------------------------------
  console.log("--- 1. Testing CSV Parser & RFC 4180 Compliance ---");

  // 1.1 Quoted commas and newlines
  const sampleCsv = `Name,Phone,Email,Notes,Tags
"Sharma, Priya",9816011111,priya@test.com,"Likes hair spa, wants weekend slots","VIP, Bridal"
"Verma, Rahul",9816022222,rahul@test.com,"Regular haircut","Loyal"`;

  const parsed = parseCsvText(sampleCsv);
  assert(parsed.rows.length === 2, "CSV parser extracts exactly 2 data rows");
  assert(
    parsed.rows[0].raw["name"] === "Sharma, Priya" &&
      parsed.rows[0].raw["notes"] === "Likes hair spa, wants weekend slots",
    "CSV parser correctly handles quoted fields containing commas"
  );
  assert(
    parsed.rows[0].rowNumber === 2 && parsed.rows[1].rowNumber === 3,
    "CSV parser accurately assigns 1-indexed data row numbers"
  );

  // 1.2 Enforce 5,000 row limit
  let overLimitBlocked = false;
  try {
    const hugeCsvLines = ["name,phone"];
    for (let i = 0; i < 5005; i++) {
      hugeCsvLines.push(`Client ${i},98160${(10000 + (i % 90000)).toString()}`);
    }
    parseCsvText(hugeCsvLines.join("\n"), 5000);
  } catch (err: any) {
    overLimitBlocked = err.message.includes("exceeds maximum limit of 5,000 data rows");
  }
  assert(
    overLimitBlocked,
    "CSV parser strictly rejects files exceeding 5,000 data rows limit"
  );

  // --------------------------------------------------------------------------
  // TEST SECTION 2: Contact Import API (Preview & Policies)
  // --------------------------------------------------------------------------
  console.log("\n--- 2. Testing Contact Import Logic (Dry-Run & Duplicate Policies) ---");

  // 2.1 Preview mode produces zero database writes
  const initialCustomerCount = await Customer.countDocuments();

  const previewCsv = `Name,Phone,Email,Notes
Preview Client 1,${makePhone("9101")},p1@test.com,Note 1
Preview Client 2,${makePhone("9102")},p2@test.com,Note 2`;

  const { POST: importHandler } = await import("@/app/api/crm/customers/import/route");

  // Create mock request with OWNER authorization
  const mockPreviewReq = {
    headers: new Headers({
      "content-type": "application/json",
      "x-test-user-id": ownerUser._id.toString(),
      "x-test-user-role": "OWNER",
    }),
    text: async () =>
      JSON.stringify({
        action: "preview",
        csvContent: previewCsv,
        duplicatePolicy: "SKIP",
      }),
  } as any;

  // Emulate auth for testing
  (global as any).__TEST_AUTH_USER__ = {
    userId: ownerUser._id.toString(),
    role: "OWNER",
    email: ownerUser.email,
  };

  const previewRes = await importHandler(mockPreviewReq);
  const previewJson = await previewRes.json();

  const postPreviewCustomerCount = await Customer.countDocuments();
  assert(
    previewJson.success === true && previewJson.data.mode === "preview",
    "Preview API returns success with mode 'preview'"
  );
  assert(
    previewJson.data.newContactsCount === 2 && previewJson.data.validRows === 2,
    "Preview API accurately estimates 2 new contacts to insert"
  );
  assert(
    postPreviewCustomerCount === initialCustomerCount,
    "Preview mode strictly produced ZERO database writes"
  );

  // 2.2 Rejection of CSV missing required headers
  const badHeadersReq = {
    headers: new Headers({ "content-type": "application/json" }),
    text: async () =>
      JSON.stringify({
        action: "preview",
        csvContent: "Fullname,EmailAddress\nTest,test@test.com", // Missing phone!
      }),
  } as any;
  const badHeadersRes = await importHandler(badHeadersReq);
  const badHeadersJson = await badHeadersRes.json();
  assert(
    badHeadersJson.success === false && badHeadersJson.error?.code === "INVALID_CSV_HEADERS",
    "Import API rejects CSV missing required 'phone' or 'name' header"
  );

  // 2.3 Malformed phone number reporting with row numbers
  const malformedCsv = `Name,Phone
Valid Client,${makePhone("9103")}
Invalid Phone Client,12345
Valid Client 2,${makePhone("9104")}`;

  const malformedReq = {
    headers: new Headers({ "content-type": "application/json" }),
    text: async () =>
      JSON.stringify({
        action: "preview",
        csvContent: malformedCsv,
      }),
  } as any;
  const malformedRes = await importHandler(malformedReq);
  const malformedJson = await malformedRes.json();
  assert(
    malformedJson.data.invalidRows === 1 &&
      malformedJson.data.sampleErrors[0]?.row === 3 &&
      malformedJson.data.sampleErrors[0]?.error.includes("invalid"),
    "Import API accurately reports malformed phone at exact line row 3"
  );

  // 2.4 Intra-file duplicate detection
  const intraDupPhone = makePhone("9105");
  const intraDupCsv = `Name,Phone
First Occurrence,${intraDupPhone}
Second Duplicate Occurrence,${intraDupPhone}`;

  const intraDupReq = {
    headers: new Headers({ "content-type": "application/json" }),
    text: async () =>
      JSON.stringify({
        action: "preview",
        csvContent: intraDupCsv,
      }),
  } as any;
  const intraDupRes = await importHandler(intraDupReq);
  const intraDupJson = await intraDupRes.json();
  assert(
    intraDupJson.data.intraFileDuplicatesCount === 1 &&
      intraDupJson.data.sampleIntraFileDuplicates[0]?.duplicateOfRow === 2,
    "Import API accurately identifies intra-file duplicates and marks duplicateOfRow"
  );

  // 2.5 Duplicate Policy: SKIP (Default)
  const existingPhoneSkip = makePhone("9106");
  const existingCustomerSkip = await Customer.create({
    name: "Existing Skip Client",
    phone: existingPhoneSkip,
    notes: "Original Notes That Must Not Change",
    whatsappConsent: "CONSENTED",
    consentEvidence: {
      evidenceType: "WRITTEN_FORM",
      referenceId: "SKIP-TEST-REF",
      recordedBy: ownerUser._id.toString(),
    },
  });

  const newPhoneSkip = makePhone("9107");
  const skipCommitCsv = `Name,Phone,Notes
Updated Name That Must Be Ignored,${existingPhoneSkip},Overwritten Notes That Must Be Ignored
Brand New Client,${newPhoneSkip},Fresh Notes`;

  const skipCommitReq = {
    headers: new Headers({ "content-type": "application/json" }),
    text: async () =>
      JSON.stringify({
        action: "commit",
        duplicatePolicy: "SKIP",
        csvContent: skipCommitCsv,
      }),
  } as any;
  const skipCommitRes = await importHandler(skipCommitReq);
  const skipCommitJson = await skipCommitRes.json();

  assert(
    skipCommitJson.data.insertedCount === 1 && skipCommitJson.data.skippedCount === 1,
    "Commit with SKIP policy inserts 1 new contact and skips 1 existing contact"
  );

  const refreshedExistingSkip = await Customer.findById(existingCustomerSkip._id);
  assert(
    refreshedExistingSkip?.name === "Existing Skip Client" &&
      refreshedExistingSkip?.notes === "Original Notes That Must Not Change" &&
      refreshedExistingSkip?.whatsappConsent === "CONSENTED",
    "Existing customer record remained 100% untouched under SKIP policy"
  );

  const insertedNewCustomer = await Customer.findOne({ phone: newPhoneSkip });
  assert(
    insertedNewCustomer?.whatsappConsent === "PENDING" &&
      insertedNewCustomer?.whatsappConsentSource === "IMPORT",
    "Newly inserted contact strictly received PENDING consent and IMPORT source"
  );

  // 2.6 Duplicate Policy: UPDATE (Preserves Consent & OPTED_OUT)
  const existingPhoneUpdate = makePhone("9108");
  const existingCustomerUpdate = await Customer.create({
    name: "Original Name",
    phone: existingPhoneUpdate,
    notes: "Old Note",
    tags: ["ExistingTag"],
    whatsappConsent: "OPTED_OUT", // CRITICAL: This MUST NOT be overwritten!
  });

  const updateCommitCsv = `Name,Phone,Notes,Tags,Consent
New Name,${existingPhoneUpdate},Updated Note,"NewTag, Imported","CONSENTED"`; // Attempt to inject CONSENTED!

  const updateCommitReq = {
    headers: new Headers({ "content-type": "application/json" }),
    text: async () =>
      JSON.stringify({
        action: "commit",
        duplicatePolicy: "UPDATE",
        csvContent: updateCommitCsv,
      }),
  } as any;
  const updateCommitRes = await importHandler(updateCommitReq);
  const updateCommitJson = await updateCommitRes.json();

  assert(
    updateCommitJson.data.updatedCount === 1,
    "Commit with UPDATE policy modified 1 existing contact"
  );

  const refreshedExistingUpdate = await Customer.findById(existingCustomerUpdate._id);
  assert(
    refreshedExistingUpdate?.name === "New Name" &&
      refreshedExistingUpdate?.notes === "Updated Note" &&
      refreshedExistingUpdate?.tags.includes("NewTag"),
    "Existing customer profile fields, notes, and tags updated successfully"
  );
  assert(
    refreshedExistingUpdate?.whatsappConsent === "OPTED_OUT",
    "CRITICAL: OPTED_OUT status strictly preserved; CSV consent injection blocked!"
  );

  // --------------------------------------------------------------------------
  // TEST SECTION 3: Consent Management API (POST /api/crm/customers/[id]/consent)
  // --------------------------------------------------------------------------
  console.log("\n--- 3. Testing Consent Management API & OWNER Attribution ---");

  const { POST: consentHandler } = await import(
    "@/app/api/crm/customers/[id]/consent/route"
  );

  const targetCustomer = await Customer.create({
    name: `Consent Test Customer ${testSuffix}`,
    phone: makePhone("9109"),
  });
  assert(
    targetCustomer.whatsappConsent === "PENDING",
    "Test customer initially in PENDING consent"
  );

  // 3.1 Non-OWNER authorization rejection
  const staffConsentReq = {
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => ({ status: "CONSENTED", evidenceType: "WRITTEN_FORM", referenceId: "REF-1" }),
  } as any;

  (global as any).__TEST_AUTH_USER__ = {
    userId: staffUser._id.toString(),
    role: "STAFF",
    email: staffUser.email,
  };

  const staffConsentRes = await consentHandler(staffConsentReq, {
    params: { id: targetCustomer._id.toString() },
  });
  const staffConsentJson = await staffConsentRes.json();
  assert(
    staffConsentJson.success === false && staffConsentRes.status === 403,
    "Consent API strictly rejects STAFF role with 403 Forbidden"
  );

  // Switch to OWNER
  (global as any).__TEST_AUTH_USER__ = {
    userId: ownerUser._id.toString(),
    role: "OWNER",
    email: ownerUser.email,
  };

  // 3.2 Missing evidenceType rejected
  const noEvidenceTypeReq = {
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => ({ status: "CONSENTED", referenceId: "REF-1" }),
  } as any;
  const noEvidenceTypeRes = await consentHandler(noEvidenceTypeReq, {
    params: { id: targetCustomer._id.toString() },
  });
  const noEvidenceTypeJson = await noEvidenceTypeRes.json();
  assert(
    noEvidenceTypeJson.success === false &&
      noEvidenceTypeJson.error?.code === "MISSING_EVIDENCE_TYPE",
    "Consent API rejects granting CONSENTED without evidenceType"
  );

  // 3.3 Missing referenceId rejected
  const noRefIdReq = {
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => ({ status: "CONSENTED", evidenceType: "WRITTEN_FORM" }),
  } as any;
  const noRefIdRes = await consentHandler(noRefIdReq, {
    params: { id: targetCustomer._id.toString() },
  });
  const noRefIdJson = await noRefIdRes.json();
  assert(
    noRefIdJson.success === false && noRefIdJson.error?.code === "MISSING_REFERENCE_ID",
    "Consent API rejects granting CONSENTED without mandatory referenceId"
  );

  // 3.4 VERIFIED_VERBAL missing context rejected
  const verbalNoContextReq = {
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => ({
      status: "CONSENTED",
      evidenceType: "VERIFIED_VERBAL",
      referenceId: "VERBAL-001",
      verifiedVerbalDetails: { verifiedBy: "Owner" }, // Missing context!
    }),
  } as any;
  const verbalNoContextRes = await consentHandler(verbalNoContextReq, {
    params: { id: targetCustomer._id.toString() },
  });
  const verbalNoContextJson = await verbalNoContextRes.json();
  assert(
    verbalNoContextJson.success === false &&
      (verbalNoContextJson.error?.code === "MISSING_VERBAL_DETAILS" ||
        verbalNoContextJson.error?.code === "VALIDATION_ERROR"),
    "Consent API rejects VERIFIED_VERBAL without verifiedBy and operational context"
  );

  // 3.5 Successful OWNER consent grant with documented evidence
  const validConsentReq = {
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => ({
      status: "CONSENTED",
      evidenceType: "WRITTEN_FORM",
      referenceId: `FORM-REC-${testSuffix}`,
      notes: "Signed physical consultation card during consultation",
    }),
  } as any;
  const validConsentRes = await consentHandler(validConsentReq, {
    params: { id: targetCustomer._id.toString() },
  });
  const validConsentJson = await validConsentRes.json();

  assert(
    validConsentJson.success === true &&
      validConsentJson.data.whatsappConsent === "CONSENTED",
    "Consent API successfully transitions customer to CONSENTED"
  );

  const updatedTargetCustomer = await Customer.findById(targetCustomer._id);
  assert(
    updatedTargetCustomer?.consentEvidence?.referenceId === `FORM-REC-${testSuffix}` &&
      updatedTargetCustomer?.consentEvidence?.recordedBy === ownerUser._id.toString(),
    "Customer consentEvidence correctly records referenceId and authenticated OWNER user ID"
  );

  // 3.6 Transitioning to OPTED_OUT
  const optOutReq = {
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => ({
      status: "OPTED_OUT",
      notes: "Customer verbally requested opt-out during front-desk checkout",
    }),
  } as any;
  const optOutRes = await consentHandler(optOutReq, {
    params: { id: targetCustomer._id.toString() },
  });
  const optOutJson = await optOutRes.json();

  assert(
    optOutJson.success === true && optOutJson.data.whatsappConsent === "OPTED_OUT",
    "Consent API successfully records OPTED_OUT status"
  );

  // --------------------------------------------------------------------------
  // TEST SECTION 4: Audience Segmentation Engine & Safe Query Builder
  // --------------------------------------------------------------------------
  console.log("\n--- 4. Testing Audience Segmentation Engine & Breakdown Metrics ---");

  // 4.1 Security: Prohibit MongoDB operator injection
  let injectionBlocked = false;
  try {
    validateAndSanitizeAudienceFilter({
      $where: "sleep(5000)",
      minSpend: 1000,
    });
  } catch (err: any) {
    injectionBlocked = err.message.includes("MongoDB operator keys are prohibited");
  }
  assert(injectionBlocked, "Query builder strictly blocks '$' operator injection");

  let dotKeyBlocked = false;
  try {
    validateAndSanitizeAudienceFilter({
      "birthday.month": 5, // Dot notation injection
    });
  } catch (err: any) {
    dotKeyBlocked = err.message.includes("MongoDB operator keys are prohibited");
  }
  assert(dotKeyBlocked, "Query builder strictly blocks dot-key path injection");

  // 4.2 Seed fixture group for mathematical segmentation testing
  const tagSegment = `seg_test_${testSuffix}`;

  // Customer 1: CONSENTED, active, spend: 3000, visits: 3, haircut, not on cooldown
  const custEligible = await Customer.create({
    name: "Segment Eligible Consented",
    phone: makePhone("9201"),
    tags: [tagSegment],
    totalSpend: 3000,
    totalVisits: 3,
    serviceCategories: ["HAIRCUT"],
    whatsappConsent: "CONSENTED",
    consentEvidence: {
      evidenceType: "WRITTEN_FORM",
      referenceId: "SEG-01",
      recordedBy: ownerUser._id.toString(),
    },
  });

  // Customer 2: CONSENTED, spend: 3500, visits: 4, haircut, ON COOLDOWN
  const custOnCooldown = await Customer.create({
    name: "Segment On Cooldown",
    phone: makePhone("9202"),
    tags: [tagSegment],
    totalSpend: 3500,
    totalVisits: 4,
    serviceCategories: ["HAIRCUT"],
    whatsappConsent: "CONSENTED",
    consentEvidence: {
      evidenceType: "WRITTEN_FORM",
      referenceId: "SEG-02",
      recordedBy: ownerUser._id.toString(),
    },
    marketingCooldownUntil: new Date(Date.now() + 5 * 86400000), // Active 5 more days
  });

  // Customer 3: PENDING, spend: 4000, visits: 2, haircut
  const custPending = await Customer.create({
    name: "Segment Pending Client",
    phone: makePhone("9203"),
    tags: [tagSegment],
    totalSpend: 4000,
    totalVisits: 2,
    serviceCategories: ["HAIRCUT"],
    whatsappConsent: "PENDING",
  });

  // Customer 4: OPTED_OUT, spend: 5000, visits: 5, haircut
  const custOptedOut = await Customer.create({
    name: "Segment Opted Out Client",
    phone: makePhone("9204"),
    tags: [tagSegment],
    totalSpend: 5000,
    totalVisits: 5,
    serviceCategories: ["HAIRCUT"],
    whatsappConsent: "OPTED_OUT",
  });

  // Calculate breakdown for target tag
  const breakdown = await calculateAudienceBreakdown({
    tags: [tagSegment],
    minSpend: 2000,
    serviceCategories: ["HAIRCUT"],
  });

  assert(
    breakdown.totalMatching === 4,
    `totalMatching equals 4 (Actual: ${breakdown.totalMatching})`
  );
  assert(
    breakdown.eligibleConsented === 1,
    `eligibleConsented equals 1 (Only Customer 1; Actual: ${breakdown.eligibleConsented})`
  );
  assert(
    breakdown.excludedPending === 1,
    `excludedPending equals 1 (Customer 3; Actual: ${breakdown.excludedPending})`
  );
  assert(
    breakdown.excludedOptedOut === 1,
    `excludedOptedOut equals 1 (Customer 4; Actual: ${breakdown.excludedOptedOut})`
  );
  assert(
    breakdown.excludedOnCooldown === 1,
    `excludedOnCooldown equals 1 (Customer 2; Actual: ${breakdown.excludedOnCooldown})`
  );
  assert(
    breakdown.netDispatchable === 1,
    `netDispatchable equals eligibleConsented (Actual: ${breakdown.netDispatchable})`
  );

  // 4.3 SavedAudienceSegment Model CRUD & API Endpoints
  const { GET: getSegments, POST: postSegments } = await import(
    "@/app/api/crm/segments/route"
  );
  const { GET: getSingleSegment, PUT: putSingleSegment, DELETE: deleteSingleSegment } = await import(
    "@/app/api/crm/segments/[id]/route"
  );

  // Create Segment
  const createSegmentReq = {
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => ({
      name: `VIP Haircut Segment ${testSuffix}`,
      description: "High spend clients with haircut history",
      criteria: {
        tags: [tagSegment],
        minSpend: 2500,
        serviceCategories: ["HAIRCUT"],
      },
    }),
  } as any;

  const createSegmentRes = await postSegments(createSegmentReq);
  const createSegmentJson = await createSegmentRes.json();

  assert(
    createSegmentJson.success === true && createSegmentRes.status === 201,
    "POST /api/crm/segments creates new saved segment"
  );
  assert(
    createSegmentJson.data.segment.cachedEligibleCount === 1,
    "Saved segment records initial cachedEligibleCount"
  );

  const segmentId = createSegmentJson.data.segment._id;

  // List Segments
  const listSegmentsRes = await getSegments();
  const listSegmentsJson = await listSegmentsRes.json();
  assert(
    listSegmentsJson.success === true &&
      listSegmentsJson.data.segments.some((s: any) => s._id === segmentId),
    "GET /api/crm/segments lists saved segments"
  );

  // Get Single Segment
  const getOneRes = await getSingleSegment({} as any, { params: { id: segmentId } });
  const getOneJson = await getOneRes.json();
  assert(
    getOneJson.success === true && getOneJson.data.segment._id === segmentId,
    "GET /api/crm/segments/[id] retrieves saved segment"
  );

  // Update Segment
  const updateSegmentReq = {
    json: async () => ({
      description: "Updated VIP Haircut description",
      criteria: {
        tags: [tagSegment],
        minSpend: 3200, // Higher spend threshold
      },
    }),
  } as any;
  const updateSegmentRes = await putSingleSegment(updateSegmentReq, { params: { id: segmentId } });
  const updateSegmentJson = await updateSegmentRes.json();
  assert(
    updateSegmentJson.success === true &&
      updateSegmentJson.data.segment.description === "Updated VIP Haircut description",
    "PUT /api/crm/segments/[id] updates saved segment"
  );

  // Delete Segment
  const deleteSegmentRes = await deleteSingleSegment({} as any, { params: { id: segmentId } });
  const deleteSegmentJson = await deleteSegmentRes.json();
  assert(
    deleteSegmentJson.success === true && deleteSegmentJson.data.deletedId === segmentId,
    "DELETE /api/crm/segments/[id] removes saved segment"
  );

  // --------------------------------------------------------------------------
  // CLEANUP TEST FIXTURES
  // --------------------------------------------------------------------------
  await Customer.deleteMany({
    _id: {
      $in: [
        existingCustomerSkip._id,
        insertedNewCustomer?._id,
        existingCustomerUpdate._id,
        targetCustomer._id,
        custEligible._id,
        custOnCooldown._id,
        custPending._id,
        custOptedOut._id,
      ],
    },
  });
  await User.deleteMany({ _id: { $in: [ownerUser._id, staffUser._id] } });

  console.log("\n=======================================================");
  console.log(` Phase 2 Test Results: ${testsPassed} PASSED, ${testsFailed} FAILED`);
  console.log("=======================================================\n");

  if (testsFailed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runPhase2Tests().catch((err) => {
  console.error("Fatal Phase 2 test suite error:", err);
  process.exit(1);
});
