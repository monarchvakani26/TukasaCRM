process.env.ALLOW_TEST_AUTH = "true";

import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { User } from "@/lib/db/models/User";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { Appointment } from "@/lib/db/models/Appointment";
import {
  GET as getCustomersRoute,
  POST as createCustomerRoute,
} from "@/app/api/crm/customers/route";
import {
  GET as getCustomerProfileRoute,
  PATCH as patchCustomerRoute,
} from "@/app/api/crm/customers/[id]/route";
import { POST as consentRoute } from "@/app/api/crm/customers/[id]/consent/route";
import { POST as importRoute } from "@/app/api/crm/customers/import/route";
import {
  GET as getAppointmentsRoute,
  POST as createAppointmentRoute,
} from "@/app/api/crm/appointments/route";
import { PATCH as patchServiceRoute } from "@/app/api/crm/services/[id]/route";

function assert(condition: boolean, msg: string): asserts condition {
  if (!condition) {
    throw new Error(`[FAIL] ${msg}`);
  }
}

async function runMilestone6Phase2Tests() {
  console.log("\n================================================================================");
  console.log(" Tukasa Salon CRM — Milestone 6 Phase 2 Verification Test Suite");
  console.log("================================================================================\n");

  await connectToDatabase();
  await Customer.init();
  await Appointment.init();
  await Service.init();

  const testSuffix = Date.now().toString().slice(-5);

  // Setup Users using NextAuth session shape (`id` instead of `userId`)
  const ownerUser =
    (await User.findOne({ role: "OWNER" })) ||
    (await User.create({
      name: "Owner M6 Phase2",
      email: `owner_m6p2_${testSuffix}@tukasa.test`,
      passwordHash: "hash_test_123",
      role: "OWNER",
      status: "ACTIVE",
    }));

  const receptionistUser =
    (await User.findOne({ role: "RECEPTIONIST" })) ||
    (await User.create({
      name: "Receptionist M6 Phase2",
      email: `recep_m6p2_${testSuffix}@tukasa.test`,
      passwordHash: "hash_test_123",
      role: "RECEPTIONIST",
      status: "ACTIVE",
    }));

  function setSessionRole(role: "OWNER" | "RECEPTIONIST" | null) {
    if (!role) {
      (global as any).__TEST_AUTH_USER__ = null;
      return;
    }
    const user = role === "OWNER" ? ownerUser : receptionistUser;
    (global as any).__TEST_AUTH_USER__ = {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
    };
  }

  try {
    // ==========================================================================
    // 1. CUSTOMER WHATSAPP CONSENT MANAGEMENT
    // ==========================================================================
    console.log("--- TEST SUITE 1: Customer WhatsApp Consent Management ---");

    const phone1 = `97100${testSuffix}`;
    setSessionRole("OWNER");

    // 1A. Cannot create customer directly as CONSENTED without evidence
    const directConsentedReq = new NextRequest("http://localhost:3000/api/crm/customers", {
      method: "POST",
      body: JSON.stringify({
        name: `Direct Consented Blocked ${testSuffix}`,
        phone: phone1,
        whatsappConsent: "CONSENTED",
      }),
    });
    const directConsentedRes = await createCustomerRoute(directConsentedReq);
    assert(
      directConsentedRes.status === 400,
      `Creating customer directly as CONSENTED must return 400, got ${directConsentedRes.status}`
    );
    console.log("  ✓ 1A: Direct customer creation cannot bypass evidence requirement for CONSENTED");

    // 1B. Create customer as PENDING cleanly
    const createCustReq = new NextRequest("http://localhost:3000/api/crm/customers", {
      method: "POST",
      body: JSON.stringify({
        name: `Aarav Mehta ${testSuffix}`,
        phone: phone1,
        whatsappConsent: "PENDING",
      }),
    });
    const createCustRes = await createCustomerRoute(createCustReq);
    const createCustJson = await createCustRes.json();
    assert(createCustRes.status === 201, `Customer creation failed: ${createCustRes.status}`);
    const custId = createCustJson.data.id;
    console.log(`  ✓ 1B: Created test customer ${custId} with PENDING consent`);

    // 1C. Receptionist blocked from consent endpoint and from bypassing via PATCH
    setSessionRole("RECEPTIONIST");
    const recepConsentReq = new NextRequest(
      `http://localhost:3000/api/crm/customers/${custId}/consent`,
      {
        method: "POST",
        body: JSON.stringify({
          status: "CONSENTED",
          evidenceType: "WRITTEN_FORM",
          referenceId: "FORM-BYPASS-01",
        }),
      }
    );
    const recepConsentRes = await consentRoute(recepConsentReq, { params: { id: custId } });
    assert(
      recepConsentRes.status === 403,
      `Receptionist must get 403 on consent route, got ${recepConsentRes.status}`
    );

    const recepPatchBypassReq = new NextRequest(
      `http://localhost:3000/api/crm/customers/${custId}`,
      {
        method: "PATCH",
        body: JSON.stringify({ whatsappConsent: "CONSENTED" }),
      }
    );
    const recepPatchBypassRes = await patchCustomerRoute(recepPatchBypassReq, {
      params: { id: custId },
    });
    assert(
      recepPatchBypassRes.status === 403,
      `Receptionist PATCH consent bypass must return 403, got ${recepPatchBypassRes.status}`
    );
    console.log("  ✓ 1C: Receptionist strictly blocked from consent management & PATCH bypass");

    // 1D. OWNER grants CONSENTED using NextAuth `id` (verifying actorId fix) & creates audit entry
    setSessionRole("OWNER");
    const grantReq = new NextRequest(
      `http://localhost:3000/api/crm/customers/${custId}/consent`,
      {
        method: "POST",
        body: JSON.stringify({
          status: "CONSENTED",
          evidenceType: "VERIFIED_VERBAL",
          referenceId: `VERBAL-${testSuffix}`,
          notes: "Confirmed during checkout consultation",
          verifiedVerbalDetails: {
            verifiedBy: ownerUser.name,
            context: "Front desk reception confirmation",
          },
        }),
      }
    );
    const grantRes = await consentRoute(grantReq, { params: { id: custId } });
    const grantJson = await grantRes.json();
    assert(grantRes.status === 200, `Consent grant should return 200, got ${grantRes.status}`);
    assert(
      grantJson.data.whatsappConsent === "CONSENTED" &&
        grantJson.data.consentEvidence?.referenceId === `VERBAL-${testSuffix}` &&
        grantJson.data.consentEvidence?.recordedBy === ownerUser._id.toString() &&
        grantJson.data.consentAuditLog?.length === 1,
      "Consent grant must record evidence, owner actor ID, timestamp, and audit log entry"
    );
    console.log("  ✓ 1D: OWNER granted CONSENTED with evidence, timestamp & audit trail entry");

    // 1E. Transition to OPTED_OUT and verify OPTED_OUT -> PENDING protection
    const optOutReq = new NextRequest(
      `http://localhost:3000/api/crm/customers/${custId}/consent`,
      {
        method: "POST",
        body: JSON.stringify({
          status: "OPTED_OUT",
          notes: "Client asked to pause promo messages",
        }),
      }
    );
    const optOutRes = await consentRoute(optOutReq, { params: { id: custId } });
    assert(optOutRes.status === 200, "Opt-out should succeed 200");

    const resetPendingReq = new NextRequest(
      `http://localhost:3000/api/crm/customers/${custId}/consent`,
      {
        method: "POST",
        body: JSON.stringify({ status: "PENDING" }),
      }
    );
    const resetPendingRes = await consentRoute(resetPendingReq, { params: { id: custId } });
    assert(
      resetPendingRes.status === 400,
      `OPTED_OUT -> PENDING must be blocked with 400, got ${resetPendingRes.status}`
    );
    console.log("  ✓ 1E: OPTED_OUT protection blocks resetting opted-out client to PENDING");

    // 1F. CSV UPDATE import preserves OPTED_OUT and never grants consent
    const csvUpdate = `Name,Phone,Email,whatsappConsent\nAarav Updated ${testSuffix},${phone1},aarav_${testSuffix}@test.com,CONSENTED`;
    const csvReq = new NextRequest("http://localhost:3000/api/crm/customers/import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "commit",
        duplicatePolicy: "UPDATE",
        csvContent: csvUpdate,
      }),
    });
    const csvRes = await importRoute(csvReq);
    assert(csvRes.status === 200, "CSV import UPDATE should succeed");

    const profileRes = await getCustomerProfileRoute(
      new NextRequest(`http://localhost:3000/api/crm/customers/${custId}`),
      { params: { id: custId } }
    );
    const profileJson = await profileRes.json();
    assert(profileRes.status === 200, "Profile GET should return 200");
    assert(
      profileJson.data.customer.whatsappConsent === "OPTED_OUT",
      "CSV import UPDATE must preserve OPTED_OUT status"
    );
    assert(
      profileJson.data.customer.consentAuditLog?.length === 2,
      `Expected 2 audit trail entries returned by profile GET, got ${profileJson.data.customer.consentAuditLog?.length}`
    );
    console.log("  ✓ 1F: CSV UPDATE preserved OPTED_OUT; profile GET exposes complete consentAuditLog");

    // ==========================================================================
    // 2. BOOKING CUSTOMER AUTOCOMPLETE & DUPLICATE PREVENTION
    // ==========================================================================
    console.log("\n--- TEST SUITE 2: Booking Customer Autocomplete & Appointment Safety ---");

    // 2A. Search by name and by phone via GET /api/crm/customers
    setSessionRole("RECEPTIONIST");
    const byNameRes = await getCustomersRoute(
      new NextRequest(`http://localhost:3000/api/crm/customers?search=${encodeURIComponent(testSuffix)}&limit=10`)
    );
    const byNameJson = await byNameRes.json();
    assert(
      byNameRes.status === 200 &&
        byNameJson.data.customers.some((c: any) => c.id === custId),
      "Customer search by name keyword must return matching customer"
    );

    const byPhoneRes = await getCustomersRoute(
      new NextRequest(`http://localhost:3000/api/crm/customers?search=${phone1}&limit=10`)
    );
    const byPhoneJson = await byPhoneRes.json();
    assert(
      byPhoneRes.status === 200 &&
        byPhoneJson.data.customers.some((c: any) => c.id === custId),
      "Customer search by phone must return matching customer"
    );
    console.log("  ✓ 2A: Customer autocomplete endpoint searches accurately by both name & phone");

    // 2B. Create test Service and Staff for booking & service edit tests
    const testService = await Service.create({
      name: `Signature Facial ${testSuffix}`,
      category: "FACIAL_SKINCARE",
      durationMinutes: 60,
      bufferTimeMinutes: 10,
      price: 1500,
      description: "Original description",
      isActive: true,
    });
    const testStaff = await Staff.create({
      name: `Stylist ${testSuffix}`,
      phone: `97200${testSuffix}`,
      role: "Senior Stylist",
      isActive: true,
    });

    const customersBeforeBooking = await Customer.countDocuments({ phone: phone1 });

    // 2C. Book appointment with selected customerId (no duplicate customer created)
    const bookingDate = "2027-01-15";
    const bookReq1 = new NextRequest("http://localhost:3000/api/crm/appointments", {
      method: "POST",
      body: JSON.stringify({
        serviceId: testService._id.toString(),
        date: bookingDate,
        startTime: "11:00",
        customerId: custId,
        staffId: testStaff._id.toString(),
        source: "WALK_IN",
      }),
    });
    const bookRes1 = await createAppointmentRoute(bookReq1);
    const bookJson1 = await bookRes1.json();
    assert(bookRes1.status === 201, `Appointment booking failed: ${JSON.stringify(bookJson1)}`);
    const apptId1 = bookJson1.data.id;

    const customersAfterBooking = await Customer.countDocuments({ phone: phone1 });
    assert(
      customersBeforeBooking === 1 && customersAfterBooking === 1,
      "Selecting existing customer must not create duplicate customer records"
    );
    console.log("  ✓ 2B: Booking with selected customerId preserved single customer record");

    // 2D. Double-booking prevention still blocks conflicting slot
    const conflictReq = new NextRequest("http://localhost:3000/api/crm/appointments", {
      method: "POST",
      body: JSON.stringify({
        serviceId: testService._id.toString(),
        date: bookingDate,
        startTime: "11:30", // overlaps 11:00-12:00
        customerId: custId,
        staffId: testStaff._id.toString(),
        source: "PHONE_BOOKING",
      }),
    });
    const conflictRes = await createAppointmentRoute(conflictReq);
    assert(
      conflictRes.status === 409,
      `Overlapping stylist slot must return 409 SLOT_CONFLICT, got ${conflictRes.status}`
    );
    console.log("  ✓ 2C: Double-booking prevention remains intact (409 SLOT_CONFLICT)");

    // 2E. Non-existent customerId rejected with 404
    const missingCustBookReq = new NextRequest("http://localhost:3000/api/crm/appointments", {
      method: "POST",
      body: JSON.stringify({
        serviceId: testService._id.toString(),
        date: bookingDate,
        startTime: "14:00",
        customerId: new mongoose.Types.ObjectId().toString(),
        source: "WALK_IN",
      }),
    });
    const missingCustBookRes = await createAppointmentRoute(missingCustBookReq);
    assert(
      missingCustBookRes.status === 404,
      `Booking with unknown customerId must return 404, got ${missingCustBookRes.status}`
    );
    console.log("  ✓ 2D: Booking with invalid/missing customerId cleanly returns 404");

    // ==========================================================================
    // 3. SERVICE EDITING & APPOINTMENT HISTORY PRESERVATION
    // ==========================================================================
    console.log("\n--- TEST SUITE 3: Service Editing & History Preservation ---");

    // 3A. Receptionist blocked from editing services
    setSessionRole("RECEPTIONIST");
    const recepSvcReq = new NextRequest(
      `http://localhost:3000/api/crm/services/${testService._id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ price: 9999 }),
      }
    );
    const recepSvcRes = await patchServiceRoute(recepSvcReq, {
      params: { id: testService._id.toString() },
    });
    assert(
      recepSvcRes.status === 403,
      `Receptionist must get 403 when editing services, got ${recepSvcRes.status}`
    );
    console.log("  ✓ 3A: Receptionist blocked with 403 Forbidden from editing services");

    // 3B. OWNER updates all editable service fields
    setSessionRole("OWNER");
    const editSvcReq = new NextRequest(
      `http://localhost:3000/api/crm/services/${testService._id}`,
      {
        method: "PATCH",
        body: JSON.stringify({
          name: `Royal Gold Facial ${testSuffix}`,
          category: "MAKEUP_BRIDAL",
          durationMinutes: 90,
          bufferTimeMinutes: 15,
          price: 2200,
          description: "Updated luxury facial package with gold serum",
          isActive: true,
        }),
      }
    );
    const editSvcRes = await patchServiceRoute(editSvcReq, {
      params: { id: testService._id.toString() },
    });
    const editSvcJson = await editSvcRes.json();
    assert(editSvcRes.status === 200, `Service edit failed: ${JSON.stringify(editSvcJson)}`);
    assert(
      editSvcJson.data.service.name === `Royal Gold Facial ${testSuffix}` &&
        editSvcJson.data.service.category === "MAKEUP_BRIDAL" &&
        editSvcJson.data.service.durationMinutes === 90 &&
        editSvcJson.data.service.bufferTimeMinutes === 15 &&
        editSvcJson.data.service.price === 2200 &&
        editSvcJson.data.service.description === "Updated luxury facial package with gold serum",
      "All service fields updated accurately"
    );
    console.log("  ✓ 3B: OWNER updated service name, category, duration, buffer, price & description");

    // 3C. Existing appointment preserves original booked price snapshot & service reference
    const apptInDb = await Appointment.findById(apptId1).lean();
    assert(
      !!apptInDb &&
        apptInDb.serviceId.toString() === testService._id.toString() &&
        apptInDb.price === 1500,
      `Existing appointment must preserve original booked price 1500, found ${apptInDb?.price}`
    );

    const apptsListRes = await getAppointmentsRoute(
      new NextRequest(`http://localhost:3000/api/crm/appointments?date=${bookingDate}`)
    );
    const apptsListJson = await apptsListRes.json();
    const matchedAppt = apptsListJson.data.appointments.find((a: any) => a.id === apptId1);
    assert(
      matchedAppt &&
        matchedAppt.price === 1500 &&
        matchedAppt.serviceId === testService._id.toString(),
      "Appointments API preserves booked price and valid serviceId reference"
    );
    console.log("  ✓ 3C: Existing appointment preserves original price snapshot & service reference");

    // 3D. Deactivating service blocks new bookings while preserving history
    const deactivateReq = new NextRequest(
      `http://localhost:3000/api/crm/services/${testService._id}`,
      {
        method: "PATCH",
        body: JSON.stringify({ isActive: false }),
      }
    );
    const deactivateRes = await patchServiceRoute(deactivateReq, {
      params: { id: testService._id.toString() },
    });
    assert(deactivateRes.status === 200, "Deactivating service should succeed 200");

    const inactiveBookReq = new NextRequest("http://localhost:3000/api/crm/appointments", {
      method: "POST",
      body: JSON.stringify({
        serviceId: testService._id.toString(),
        date: bookingDate,
        startTime: "15:00",
        customerId: custId,
        staffId: testStaff._id.toString(),
        source: "WALK_IN",
      }),
    });
    const inactiveBookRes = await createAppointmentRoute(inactiveBookReq);
    assert(
      inactiveBookRes.status === 400,
      `Booking an inactive service must return 400 SERVICE_INACTIVE, got ${inactiveBookRes.status}`
    );
    console.log("  ✓ 3D: Inactive service blocks new bookings while preserving historical appointment");

    // Cleanup test records
    await Appointment.deleteMany({ _id: apptId1 });
    await Service.deleteOne({ _id: testService._id });
    await Staff.deleteOne({ _id: testStaff._id });
    await Customer.deleteOne({ _id: custId });

    console.log("\n================================================================================");
    console.log(" ALL MILESTONE 6 PHASE 2 TESTS PASSED SUCCESSFULLY! (100% SUCCESS RATE)");
    console.log("================================================================================\n");
  } finally {
    (global as any).__TEST_AUTH_USER__ = null;
  }
}

runMilestone6Phase2Tests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\n❌ Test execution failed:", err);
    process.exit(1);
  });
