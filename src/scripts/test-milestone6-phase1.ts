import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { User } from "@/lib/db/models/User";
import { Customer } from "@/lib/db/models/Customer";
import { SavedAudienceSegment } from "@/lib/db/models/SavedAudienceSegment";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { POST as importRoute } from "@/app/api/crm/customers/import/route";
import {
  GET as getSegmentsRoute,
  POST as createSegmentRoute,
} from "@/app/api/crm/segments/route";
import { POST as previewSegmentRoute } from "@/app/api/crm/segments/preview/route";
import {
  GET as getSegmentByIdRoute,
  PUT as updateSegmentRoute,
  DELETE as deleteSegmentRoute,
} from "@/app/api/crm/segments/[id]/route";
import {
  GET as getCampaignsRoute,
  POST as createCampaignRoute,
} from "@/app/api/crm/campaigns/route";
import { POST as prepareCampaignRoute } from "@/app/api/crm/campaigns/[id]/prepare/route";
import { POST as pauseCampaignRoute } from "@/app/api/crm/campaigns/[id]/pause/route";
import { POST as resumeCampaignRoute } from "@/app/api/crm/campaigns/[id]/resume/route";
import { POST as cancelCampaignRoute } from "@/app/api/crm/campaigns/[id]/cancel/route";
import { GET as getCampaignRecipientsRoute } from "@/app/api/crm/campaigns/[id]/recipients/route";
import { NextRequest } from "next/server";
import { getServerSession } from "next-auth";

// Enable test auth for unit and integration testing
process.env.ALLOW_TEST_AUTH = "true";

function assert(condition: boolean, msg: string): asserts condition {
  if (!condition) {
    throw new Error(`[FAIL] ${msg}`);
  }
}

async function runMilestone6Phase1Tests() {
  console.log("\n================================================================================");
  console.log(" Tukasa Salon CRM — Milestone 6 Phase 1 Frontend Integration Test Suite");
  console.log("================================================================================\n");

  await connectToDatabase();
  const testSuffix5 = Date.now().toString().slice(-5);

  // 1. Setup Users for OWNER and RECEPTIONIST
  const ownerUser =
    (await User.findOne({ role: "OWNER" })) ||
    (await User.create({
      name: "Owner M6 Phase1",
      email: `owner_m6p1_${testSuffix5}@tukasa.test`,
      passwordHash: "hash_test_123",
      role: "OWNER",
      isActive: true,
    }));

  const staffUser =
    (await User.findOne({ role: "RECEPTIONIST" })) ||
    (await User.create({
      name: "Receptionist M6 Phase1",
      email: `receptionist_m6p1_${testSuffix5}@tukasa.test`,
      passwordHash: "hash_test_123",
      role: "RECEPTIONIST",
      isActive: true,
    }));

  console.log(`[AUTH] Owner user: ${ownerUser.email} (ID: ${ownerUser._id})`);
  console.log(`[AUTH] Receptionist user: ${staffUser.email} (ID: ${staffUser._id})`);

  // Helper to switch session
  function setSessionRole(role: "OWNER" | "RECEPTIONIST" | null) {
    if (!role) {
      (global as any).__TEST_AUTH_USER__ = null;
      return;
    }
    const user = role === "OWNER" ? ownerUser : staffUser;
    (global as any).__TEST_AUTH_USER__ = {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
    };
  }

  try {
    // ============================================================================
    // TEST 1: CSV Contact Import API
    // ============================================================================
    console.log("\n--- TEST SUITE 1: CSV Contact Import & Consent Policy ---");

    // 1A: Receptionist access must be strictly forbidden (403)
    setSessionRole("RECEPTIONIST");
    const formDataUnauthorized = new FormData();
    const reqUnauthorized = new NextRequest("http://localhost:3000/api/crm/customers/import", {
      method: "POST",
      body: formDataUnauthorized,
    });
    const resUnauthorized = await importRoute(reqUnauthorized);
    assert(
      resUnauthorized.status === 403,
      `Receptionist must be rejected with 403 on CSV import, got ${resUnauthorized.status}`
    );
    console.log("  ✓ 1A: Receptionist blocked with 403 Forbidden from contact import");

    // 1B: CSV Preview Dry-Run with valid & invalid rows
    setSessionRole("OWNER");
    const csvContent = [
      "Full Name,Phone Number,Email,Gender,Birthday,Tags",
      `Priya Sharma,98160${testSuffix5},priya_${testSuffix5}@example.com,FEMALE,1995-05-15,"Hair Spa, VIP"`,
      `Amit Kumar,98161${testSuffix5},amit_${testSuffix5}@example.com,MALE,1990-11-20,Beard Grooming`,
      `Invalid Phone Customer,12345,invalid@example.com,FEMALE,,General`, // Invalid 5-digit phone
    ].join("\n");

    const csvBlob = new Blob([csvContent], { type: "text/csv" });
    const previewFormData = new FormData();
    previewFormData.append("file", csvBlob, "test_contacts.csv");
    previewFormData.append("action", "preview");
    previewFormData.append("duplicatePolicy", "SKIP");

    const previewReq = new NextRequest("http://localhost:3000/api/crm/customers/import", {
      method: "POST",
      body: previewFormData,
    });
    const previewRes = await importRoute(previewReq);
    const previewData = await previewRes.json();

    assert(previewRes.status === 200, `Preview should succeed 200, got ${previewRes.status}`);
    assert(previewData.success === true, "Preview response must have success=true");
    assert(previewData.data.totalRows === 3, `Expected 3 total rows, got ${previewData.data.totalRows}`);
    assert(previewData.data.validRows === 2, `Expected 2 valid rows, got ${previewData.data.validRows}`);
    assert(previewData.data.invalidRows === 1, `Expected 1 invalid row, got ${previewData.data.invalidRows}`);
    assert(previewData.data.sampleErrors.length === 1, "Expected 1 validation error recorded");
    console.log("  ✓ 1B: CSV preview correctly validated rows (2 valid, 1 error with invalid phone number)");

    // 1C: CSV Commit - Verify Customers created with STRICT PENDING consent
    const commitFormData = new FormData();
    commitFormData.append("file", csvBlob, "test_contacts.csv");
    commitFormData.append("action", "commit");
    commitFormData.append("duplicatePolicy", "SKIP");

    const commitReq = new NextRequest("http://localhost:3000/api/crm/customers/import", {
      method: "POST",
      body: commitFormData,
    });
    const commitRes = await importRoute(commitReq);
    const commitData = await commitRes.json();

    assert(commitRes.status === 200, `Commit should succeed 200, got ${commitRes.status}`);
    assert(commitData.data.insertedCount === 2, `Expected 2 inserted customers, got ${commitData.data.insertedCount}`);

    // Verify database state: consent MUST be PENDING (never CONSENTED)
    const priyaInDb = await Customer.findOne({ phone: `98160${testSuffix5}` });
    assert(!!priyaInDb, "Priya Sharma should be created in DB with normalized phone 98160...");
    assert(
      priyaInDb.whatsappConsent === "PENDING",
      `Imported customer MUST have PENDING consent, found: ${priyaInDb.whatsappConsent}`
    );
    assert(
      priyaInDb.whatsappConsentSource === "IMPORT",
      `Consent source must be IMPORT, found: ${priyaInDb.whatsappConsentSource}`
    );
    console.log("  ✓ 1C: CSV commit persisted customers and strictly enforced PENDING consent policy");

    // 1D: Duplicate Policy SKIP vs UPDATE
    // Commit again with SKIP policy: 0 inserted, 2 skipped
    const commitSkipReq = new NextRequest("http://localhost:3000/api/crm/customers/import", {
      method: "POST",
      body: commitFormData,
    });
    const commitSkipRes = await importRoute(commitSkipReq);
    const commitSkipData = await commitSkipRes.json();
    assert(commitSkipData.data.insertedCount === 0, `Expected 0 inserted on duplicate skip, got ${commitSkipData.data.insertedCount}`);
    assert(commitSkipData.data.skippedCount === 2, `Expected 2 skipped on duplicate skip, got ${commitSkipData.data.skippedCount}`);
    console.log("  ✓ 1D: Duplicate SKIP policy correctly skipped existing contacts");

    // ============================================================================
    // TEST 2: Audience Segments API
    // ============================================================================
    console.log("\n--- TEST SUITE 2: Audience Segments Interface & Criteria ---");

    // 2A: Receptionist blocked from segments
    setSessionRole("RECEPTIONIST");
    const reqSegUnauthorized = new NextRequest("http://localhost:3000/api/crm/segments", {
      method: "GET",
    });
    const resSegUnauthorized = await getSegmentsRoute();
    assert(resSegUnauthorized.status === 403, `Receptionist must be rejected with 403 on segments, got ${resSegUnauthorized.status}`);
    console.log("  ✓ 2A: Receptionist blocked with 403 Forbidden from audience segments");

    // 2B: Preview Segment Breakdown
    setSessionRole("OWNER");
    const previewCriteriaReq = new NextRequest("http://localhost:3000/api/crm/segments/preview", {
      method: "POST",
      body: JSON.stringify({
        criteria: {
          minSpend: 0,
          gender: "FEMALE",
        },
      }),
    });
    const previewCriteriaRes = await previewSegmentRoute(previewCriteriaReq);
    const previewCriteriaData = await previewCriteriaRes.json();
    assert(previewCriteriaRes.status === 200, "Segment preview should return 200");
    assert(typeof previewCriteriaData.data.breakdown.totalMatching === "number", "Breakdown must return totalMatching");
    assert(typeof previewCriteriaData.data.breakdown.eligibleConsented === "number", "Breakdown must return eligibleConsented");
    assert(typeof previewCriteriaData.data.breakdown.excludedPending === "number", "Breakdown must return excludedPending");
    console.log(`  ✓ 2B: Audience breakdown preview computed (Total: ${previewCriteriaData.data.breakdown.totalMatching}, Eligible: ${previewCriteriaData.data.breakdown.eligibleConsented}, Excluded Pending: ${previewCriteriaData.data.breakdown.excludedPending})`);

    // 2C: Create Saved Audience Segment
    const createSegReq = new NextRequest("http://localhost:3000/api/crm/segments", {
      method: "POST",
      body: JSON.stringify({
        name: `VIP High Spenders ${testSuffix5}`,
        description: "Customers who have spent at least ₹2,000 and visited twice",
        criteria: {
          minSpend: 2000,
          minVisits: 2,
          whatsappConsent: "CONSENTED",
        },
      }),
    });
    const createSegRes = await createSegmentRoute(createSegReq);
    const createSegData = await createSegRes.json();
    assert(createSegRes.status === 201 || createSegRes.status === 200, `Create segment should return 200/201, got ${createSegRes.status}`);
    const segmentId = createSegData.data.segment._id;
    assert(!!segmentId, "Created segment must have an _id");
    console.log(`  ✓ 2C: Created saved audience segment: ${createSegData.data.segment.name} (${segmentId})`);

    // 2D: List Saved Segments
    const listSegRes = await getSegmentsRoute();
    const listSegData = await listSegRes.json();
    assert(listSegRes.status === 200, "List segments should return 200");
    assert(listSegData.data.segments.some((s: any) => s._id === segmentId), "New segment must be in listing");
    console.log(`  ✓ 2D: Saved segments listed successfully (found ${listSegData.data.count} segments)`);

    // 2E: Update Saved Segment
    const updateSegReq = new NextRequest(`http://localhost:3000/api/crm/segments/${segmentId}`, {
      method: "PUT",
      body: JSON.stringify({
        name: `VIP High Spenders Updated ${testSuffix5}`,
        criteria: {
          minSpend: 3000,
          minVisits: 3,
        },
      }),
    });
    const updateSegRes = await updateSegmentRoute(updateSegReq, { params: { id: segmentId } });
    const updateSegData = await updateSegRes.json();
    assert(updateSegRes.status === 200, "Update segment should return 200");
    assert(updateSegData.data.segment.criteria.minSpend === 3000, "Segment minSpend should be updated to 3000");
    console.log("  ✓ 2E: Saved audience segment updated successfully");

    // ============================================================================
    // TEST 3: Campaign Management API & Controls
    // ============================================================================
    console.log("\n--- TEST SUITE 3: Campaign Creation, Lifecycle Controls & UI Integration ---");

    // 3A: Receptionist blocked from campaign creation
    setSessionRole("RECEPTIONIST");
    const reqCampUnauthorized = new NextRequest("http://localhost:3000/api/crm/campaigns", {
      method: "POST",
      body: JSON.stringify({
        name: `Unauthorized Campaign ${testSuffix5}`,
        templateName: "promotional_offer",
      }),
    });
    const resCampUnauthorized = await createCampaignRoute(reqCampUnauthorized);
    assert(resCampUnauthorized.status === 403, `Receptionist must be rejected with 403, got ${resCampUnauthorized.status}`);
    console.log("  ✓ 3A: Receptionist blocked with 403 Forbidden from creating campaigns");

    // 3B: Create Consented Customer for Campaign Snapshot test
    setSessionRole("OWNER");
    const consentedCustomer = await Customer.create({
      name: `Consented Client ${testSuffix5}`,
      phone: `98162${testSuffix5}`,
      email: `consented_${testSuffix5}@example.com`,
      gender: "FEMALE",
      totalVisits: 5,
      totalSpend: 4500,
      whatsappConsent: "CONSENTED",
      whatsappConsentSource: "CRM_MANUAL",
      consentEvidence: {
        evidenceType: "WRITTEN_FORM",
        referenceId: `REF-FORM-${testSuffix5}`,
        recordedBy: ownerUser._id,
        recordedAt: new Date(),
      },
      status: "ACTIVE",
    });

    // 3C: Create Promotional Campaign Draft
    const scheduledDate = new Date(Date.now() + 86400000).toISOString();
    const createCampReq = new NextRequest("http://localhost:3000/api/crm/campaigns", {
      method: "POST",
      body: JSON.stringify({
        name: `Diwali Festival Glamour ${testSuffix5}`,
        description: "Special seasonal festival discount for Solan branch clients",
        templateName: "promotional_offer",
        templateParameters: {
          offerTitle: "Diwali Glamour 25% OFF",
          discountText: "25% OFF on all Spa & Facial services",
          validityDate: "30th November 2026",
          ctaText: "Book now via Tukasa Salon CRM",
        },
        audienceFilter: {
          minSpend: 2000,
          whatsappConsent: "CONSENTED",
        },
        scheduledFor: scheduledDate,
      }),
    });
    const createCampRes = await createCampaignRoute(createCampReq);
    const createCampData = await createCampRes.json();
    assert(createCampRes.status === 201 || createCampRes.status === 200, `Create campaign draft should return 200/201, got ${createCampRes.status}`);
    const campaignId = createCampData.data.campaign._id;
    assert(createCampData.data.campaign.status === "DRAFT", `Campaign should be in DRAFT status, got ${createCampData.data.campaign.status}`);
    console.log(`  ✓ 3B: Created campaign draft: ${createCampData.data.campaign.name} (${campaignId})`);

    // 3D: Lock & Prepare Campaign Snapshot
    const prepareReq = new NextRequest(`http://localhost:3000/api/crm/campaigns/${campaignId}/prepare`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    const prepareRes = await prepareCampaignRoute(prepareReq, { params: { id: campaignId } });
    const prepareData = await prepareRes.json();
    assert(prepareRes.status === 200, `Prepare campaign should return 200, got ${prepareRes.status}`);
    assert(prepareData.data.campaign.status === "SCHEDULED", `Prepared campaign should be SCHEDULED, got ${prepareData.data.campaign.status}`);
    assert(prepareData.data.campaign.isImmutable === true, "Prepared campaign must be marked isImmutable=true");
    assert(prepareData.data.campaign.eligibleCount >= 1, `Eligible count must be >= 1, got ${prepareData.data.campaign.eligibleCount}`);
    console.log(`  ✓ 3C: Locked and prepared campaign snapshot (Recipients: ${prepareData.data.campaign.eligibleCount}, Immutable: ${prepareData.data.campaign.isImmutable})`);

    // 3E: Pause Campaign
    // Set status to PROCESSING temporarily to test Pause transition
    await WhatsAppCampaign.findByIdAndUpdate(campaignId, { status: "PROCESSING" });

    const pauseReq = new NextRequest(`http://localhost:3000/api/crm/campaigns/${campaignId}/pause`, {
      method: "POST",
      body: JSON.stringify({ reason: "Manual operational check by Salon Owner" }),
    });
    const pauseRes = await pauseCampaignRoute(pauseReq, { params: { id: campaignId } });
    const pauseData = await pauseRes.json();
    assert(pauseRes.status === 200, `Pause campaign should return 200, got ${pauseRes.status}`);
    assert(pauseData.data.campaign.status === "PAUSED", `Campaign should be PAUSED, got ${pauseData.data.campaign.status}`);
    console.log("  ✓ 3D: Paused campaign successfully with confirmation reason");

    // 3F: Resume Campaign
    const resumeReq = new NextRequest(`http://localhost:3000/api/crm/campaigns/${campaignId}/resume`, {
      method: "POST",
      body: JSON.stringify({ reason: "Check completed, resuming dispatch" }),
    });
    const resumeRes = await resumeCampaignRoute(resumeReq, { params: { id: campaignId } });
    const resumeData = await resumeRes.json();
    assert(resumeRes.status === 200, `Resume campaign should return 200, got ${resumeRes.status}`);
    assert(resumeData.data.campaign.status === "PROCESSING", `Resumed campaign should be PROCESSING, got ${resumeData.data.campaign.status}`);
    console.log("  ✓ 3E: Resumed campaign successfully");

    // 3G: Cancel Campaign
    const cancelReq = new NextRequest(`http://localhost:3000/api/crm/campaigns/${campaignId}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason: "Promotion ended early" }),
    });
    const cancelRes = await cancelCampaignRoute(cancelReq, { params: { id: campaignId } });
    const cancelData = await cancelRes.json();
    assert(cancelRes.status === 200, `Cancel campaign should return 200, got ${cancelRes.status}`);
    assert(cancelData.data.campaign.status === "CANCELLED", `Cancelled campaign should be CANCELLED, got ${cancelData.data.campaign.status}`);
    console.log("  ✓ 3F: Cancelled campaign successfully with audit reason");

    // 3H: Inspect Campaign Recipients
    const recReq = new NextRequest(`http://localhost:3000/api/crm/campaigns/${campaignId}/recipients?page=1&limit=20`, {
      method: "GET",
    });
    const recRes = await getCampaignRecipientsRoute(recReq, { params: { id: campaignId } });
    const recData = await recRes.json();
    assert(recRes.status === 200, `Inspect recipients should return 200, got ${recRes.status}`);
    assert(recData.data.recipients.length >= 1, "Recipients list must have at least 1 record");
    assert(
      recData.data.recipients.some((r: any) => r.recipientPhone.includes(testSuffix5)),
      `Recipient phone should match test customer suffix ${testSuffix5}`
    );
    console.log(`  ✓ 3G: Inspected campaign recipients (Total: ${recData.data.total}, Sample Phone: ${recData.data.recipients[0].recipientPhone})`);

    // 3I: Clean up test segment and records
    const deleteSegReq = new NextRequest(`http://localhost:3000/api/crm/segments/${segmentId}`, {
      method: "DELETE",
    });
    await deleteSegmentRoute(deleteSegReq, { params: { id: segmentId } });
    console.log("  ✓ 3H: Test audience segment cleaned up");

    console.log("\n================================================================================");
    console.log(" ALL MILESTONE 6 PHASE 1 TESTS PASSED SUCCESSFULLY! (100% SUCCESS RATE)");
    console.log("================================================================================\n");
  } finally {
    (global as any).__TEST_AUTH_USER__ = null;
  }
}

runMilestone6Phase1Tests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\n❌ Test execution failed:", err);
    process.exit(1);
  });
