import crypto from "crypto";
import mongoose from "mongoose";
import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { Customer } from "@/lib/db/models/Customer";
import { Appointment } from "@/lib/db/models/Appointment";
import { WhatsAppMessageLog } from "@/lib/db/models/WhatsAppMessageLog";
import { WhatsAppScheduledJob } from "@/lib/db/models/WhatsAppScheduledJob";
import { Invoice } from "@/lib/db/models/Invoice";
import { Counter } from "@/lib/db/models/Counter";
import { GET as getPublicServices } from "@/app/api/v1/public/services/route";
import { GET as getPublicSlots } from "@/app/api/v1/public/slots/route";
import { POST as createPublicBooking } from "@/app/api/v1/public/bookings/route";
import { GET as getPublicBookingByRef } from "@/app/api/v1/public/bookings/[reference]/route";
import { POST as cancelPublicBooking } from "@/app/api/v1/public/bookings/[reference]/cancel/route";
import { POST as reschedulePublicBooking } from "@/app/api/v1/public/bookings/[reference]/reschedule/route";
import { GET as getCrmAppointments } from "@/app/api/crm/appointments/route";
import { GET as getCrmDashboard } from "@/app/api/crm/dashboard/route";
import { GET as getCrmCustomerDetail } from "@/app/api/crm/customers/[id]/route";
import { resolveAppointmentSummary } from "@/lib/appointments/helpers";
import {
  addDaysToDateStr,
  getKolkataNow,
  getKolkataWeekday,
  parseKolkataDateTime,
} from "@/lib/booking/kolkata-time";
import { validateSlotForBooking } from "@/lib/booking/scheduling";
import { syncWebsiteMenuToDatabase } from "./sync-website-menu";
import { WEBSITE_MENU_SERVICES } from "@/lib/salon/website-menu";
import { formatKolkataDateTime } from "@/lib/whatsapp/scheduler";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function nextWeekdayDateStr(targetWeekday: number, minDaysAhead = 7): string {
  const base = getKolkataNow().date;
  for (let offset = minDaysAhead; offset < minDaysAhead + 14; offset++) {
    const candidate = addDaysToDateStr(base, offset);
    if (getKolkataWeekday(candidate) === targetWeekday) {
      return candidate;
    }
  }
  throw new Error(`Unable to find weekday ${targetWeekday}`);
}

async function runDay1Tests() {
  console.log("=================================================================");
  console.log(" Tukasa Salon CRM — Day 1 Integration & Hardening Test Suite");
  console.log("=================================================================\n");

  const prevSim = process.env.WHATSAPP_SIMULATION_MODE;
  const prevTestAuth = process.env.ALLOW_TEST_AUTH;
  process.env.WHATSAPP_SIMULATION_MODE = "true";
  process.env.ALLOW_TEST_AUTH = "true";

  await connectToDatabase();
  await Service.syncIndexes();
  await Appointment.syncIndexes();
  await Customer.syncIndexes();

  // Enable simulated OWNER session for CRM view verification calls
  (global as any).__TEST_AUTH_USER__ = {
    id: new mongoose.Types.ObjectId().toString(),
    name: "Day1 Test Owner",
    email: "day1-owner@tukasa.test",
    role: "OWNER",
    status: "ACTIVE",
  };

  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const createdServiceIds: mongoose.Types.ObjectId[] = [];
  const createdStaffIds: mongoose.Types.ObjectId[] = [];
  const createdCustomerIds: mongoose.Types.ObjectId[] = [];
  const createdAppointmentIds: mongoose.Types.ObjectId[] = [];
  const createdInvoiceIds: mongoose.Types.ObjectId[] = [];
  const testPhones: string[] = [];

  try {
    // Clean any pre-existing rate limit buckets for test IP
    await mongoose.connection.collection("ratelimit_buckets").deleteMany({
      _id: { $regex: /^rl:.*203\.0\.113\./ } as any,
    });

    const reqHeaders = { "x-forwarded-for": "203.0.113.77" };
    const tuesdayDate = nextWeekdayDateStr(2, 14); // Future open Tuesday
    const wednesdayDate = addDaysToDateStr(tuesdayDate, 1); // Future open Wednesday
    const mondayDate = nextWeekdayDateStr(1, 7); // Future closed Monday
    const yesterdayDate = addDaysToDateStr(getKolkataNow().date, -1);

    // -----------------------------------------------------------------------
    // 0. Website Menu Sync Idempotency & Public Services Endpoint
    // -----------------------------------------------------------------------
    console.log("--- 0. Website Menu Sync & Catalogue Compatibility ---");
    const syncFirst = await syncWebsiteMenuToDatabase();
    const syncSecond = await syncWebsiteMenuToDatabase();
    assert(
      syncFirst.totalCatalogItems === WEBSITE_MENU_SERVICES.length &&
        syncSecond.created === 0 &&
        syncSecond.updated === WEBSITE_MENU_SERVICES.length,
      "Website menu sync must be 100% idempotent on repeated execution"
    );

    const servicesRes = await getPublicServices(
      new NextRequest("http://localhost:3000/api/v1/public/services", { headers: reqHeaders })
    );
    assert(servicesRes.status === 200, "GET /api/v1/public/services must return 200");
    const servicesJson = await servicesRes.json();
    assert(
      servicesJson.data.slugToId["hair-women-s-haircut-butterfly-haircut"] &&
        servicesJson.data.services.some((s: any) => s.slug === "hair-women-s-haircut-butterfly-haircut" && s.price === 750 && s.durationMinutes === 60),
      "Public services API must expose website slugs, prices, durations, and slugToId map"
    );
    console.log(`  ✓ Menu sync idempotent (${WEBSITE_MENU_SERVICES.length} Chembur services synced, zero duplicates)\n`);

    // Create dedicated test services, add-on & isolated staff for deterministic scheduling tests
    const svcCut = await Service.create({
      slug: `test-cut-${suffix}`,
      name: `Test Haircut ${suffix}`,
      category: "HAIRCUT",
      websiteCategoryId: "hair",
      durationMinutes: 30,
      bufferTimeMinutes: 0, // salon default 10 min still applies
      price: 500,
      itemKind: "SERVICE",
      isActive: true,
    });
    const svcFacial = await Service.create({
      slug: `test-facial-${suffix}`,
      name: `Test Facial ${suffix}`,
      category: "FACIAL_SKINCARE",
      websiteCategoryId: "beauty",
      durationMinutes: 45,
      bufferTimeMinutes: 15, // higher explicit buffer overrides default 10 min -> 15 min
      price: 1500,
      itemKind: "SERVICE",
      isActive: true,
    });
    const svcInactive = await Service.create({
      slug: `test-inactive-${suffix}`,
      name: `Inactive Service ${suffix}`,
      category: "OTHER",
      durationMinutes: 30,
      price: 300,
      isActive: false,
    });
    const addOnHairWash = await Service.create({
      slug: `test-addon-wash-${suffix}`,
      name: `Test Conditioning Mask ${suffix}`,
      category: "HAIR_SPA",
      websiteCategoryId: "hair",
      durationMinutes: 15,
      bufferTimeMinutes: 0,
      price: 250,
      itemKind: "ADDON",
      addOnCategoryIds: ["hair"],
      isActive: true,
    });
    const addOnNailsOnly = await Service.create({
      slug: `test-addon-nail-${suffix}`,
      name: `Test Nail Art Addon ${suffix}`,
      category: "NAILS",
      websiteCategoryId: "nails",
      durationMinutes: 15,
      bufferTimeMinutes: 0,
      price: 350,
      itemKind: "ADDON",
      addOnCategoryIds: ["nails"],
      isActive: true,
    });
    createdServiceIds.push(svcCut._id, svcFacial._id, svcInactive._id, addOnHairWash._id, addOnNailsOnly._id);

    const testStaffPrimary = await Staff.create({
      name: `Stylist Alpha ${suffix}`,
      phone: "9811100001",
      role: "Senior Stylist",
      specialties: [svcCut._id, svcFacial._id],
      workingHours: [
        { day: 0, isAvailable: true, startTime: "10:00", endTime: "19:00" },
        { day: 1, isAvailable: false, startTime: "10:00", endTime: "20:00" },
        { day: 2, isAvailable: true, startTime: "10:00", endTime: "20:00" },
        { day: 3, isAvailable: true, startTime: "10:00", endTime: "20:00" },
        { day: 4, isAvailable: true, startTime: "10:00", endTime: "20:00" },
        { day: 5, isAvailable: true, startTime: "10:00", endTime: "20:00" },
        { day: 6, isAvailable: true, startTime: "10:00", endTime: "20:30" },
      ],
      isActive: true,
    });
    const testStaffLimited = await Staff.create({
      name: `Stylist HairOnly ${suffix}`,
      phone: "9811100002",
      role: "Junior Stylist",
      specialties: [svcCut._id], // Does NOT perform svcFacial
      workingHours: [
        { day: 2, isAvailable: false, startTime: "10:00", endTime: "16:00" }, // Off on Tuesdays
        { day: 3, isAvailable: true, startTime: "11:00", endTime: "15:00" },
      ],
      isActive: true,
    });
    createdStaffIds.push(testStaffPrimary._id, testStaffLimited._id);

    // -----------------------------------------------------------------------
    // 1. Single-service booking & 4. IST Timestamp Correctness & Consent
    // -----------------------------------------------------------------------
    console.log("--- 1 & 4. Single-Service Booking, IST Timestamp, Consent ---");
    const phone1 = `98${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    testPhones.push(phone1);
    const idem1 = `idem_single_${suffix}`;

    const singleRes = await createPublicBooking(
      new NextRequest("http://localhost:3000/api/v1/public/bookings", {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          serviceId: svcCut.slug, // Book via website slug!
          date: tuesdayDate,
          startTime: "10:00",
          staffId: testStaffPrimary._id.toString(),
          customerName: "Riya Sharma",
          customerPhone: `+91 ${phone1}`,
          whatsappOptIn: true,
          idempotencyKey: idem1,
        }),
      })
    );
    const singleJson = await singleRes.json();
    assert(singleRes.status === 201, `Single-service booking failed: ${JSON.stringify(singleJson)}`);
    const ref1 = singleJson.data.bookingReference;
    const token1 = singleJson.data.manageToken;
    assert(Boolean(token1) && token1.length >= 20, "manageToken must be returned once on creation");

    const apt1 = await Appointment.findOne({ bookingReference: ref1 }).select("+publicTokenHash");
    assert(Boolean(apt1), "Booked appointment must exist in MongoDB");
    createdAppointmentIds.push(apt1!._id);
    if (apt1?.customerId) createdCustomerIds.push(apt1.customerId);

    // Check IST startAt exact match
    const expectedStartAt = new Date(`${tuesdayDate}T10:00:00+05:30`);
    assert(
      apt1!.startAt.getTime() === expectedStartAt.getTime(),
      `Expected IST startAt ${expectedStartAt.toISOString()}, got ${apt1!.startAt.toISOString()}`
    );
    const formattedIst = formatKolkataDateTime(apt1!.startAt);
    assert(
      formattedIst.timeStr.toLowerCase().includes("10:00"),
      `Expected formatted IST time to contain 10:00, got ${formattedIst.timeStr}`
    );

    // Check raw token NOT stored, SHA-256 hash stored
    const expectedHash = crypto.createHash("sha256").update(token1).digest("hex");
    assert(apt1!.publicTokenHash === expectedHash, "Appointment must store SHA-256 hash of manageToken");

    // Check explicit WhatsApp checkbox consent recorded
    const cust1 = await Customer.findById(apt1!.customerId);
    assert(
      cust1?.whatsappConsent === "CONSENTED" &&
        cust1.whatsappConsentSource === "WEB_BOOKING" &&
        cust1.consentEvidence?.evidenceType === "DIGITAL_CHECKBOX" &&
        cust1.consentEvidence?.referenceId === ref1,
      "whatsappOptIn=true must persist CONSENTED + DIGITAL_CHECKBOX evidence"
    );
    console.log("  ✓ 1 & 4: Single-service booking by slug, +05:30 IST timestamp, hashed token & opt-in verified\n");

    // -----------------------------------------------------------------------
    // 7. Buffer-time Collision (10:00 + 30m + 10m buffer = blocks until 10:40)
    // -----------------------------------------------------------------------
    console.log("--- 7. Buffer-Time Collision & Availability Parity ---");
    const slotsTueRes = await getPublicSlots(
      new NextRequest(
        `http://localhost:3000/api/v1/public/slots?serviceIds=${svcCut.slug}&date=${tuesdayDate}&staffId=${testStaffPrimary._id.toString()}`,
        { headers: reqHeaders }
      )
    );
    const slotsTueJson = await slotsTueRes.json();
    assert(slotsTueRes.status === 200, "Slots query must succeed");
    assert(!slotsTueJson.data.availableSlots.includes("10:00"), "10:00 must be unavailable");

    const nextSlotRes = await getPublicSlots(
      new NextRequest(
        `http://localhost:3000/api/v1/public/slots?serviceIds=${svcCut.slug}&next=1&staffId=${testStaffPrimary._id.toString()}`,
        { headers: reqHeaders }
      )
    );
    const nextSlotJson = await nextSlotRes.json();
    assert(
      nextSlotRes.status === 200 &&
        Boolean(nextSlotJson.data.next?.date) &&
        typeof nextSlotJson.data.next?.startMin === "number" &&
        getKolkataWeekday(nextSlotJson.data.next.date) !== 1,
      `next=1 must return first open non-Monday slot: ${JSON.stringify(nextSlotJson)}`
    );
    assert(!slotsTueJson.data.availableSlots.includes("10:15"), "10:15 must be unavailable");
    assert(!slotsTueJson.data.availableSlots.includes("10:30"), "10:30 overlaps 10-min buffer and must be unavailable");
    assert(slotsTueJson.data.availableSlots.includes("10:45"), "10:45 after buffer must be available");

    const bufferCollideRes = await createPublicBooking(
      new NextRequest("http://localhost:3000/api/v1/public/bookings", {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          serviceId: svcCut._id.toString(),
          date: tuesdayDate,
          startTime: "10:30",
          staffId: testStaffPrimary._id.toString(),
          customerName: "Buffer Collision Client",
          customerPhone: "9822200011",
        }),
      })
    );
    assert(
      bufferCollideRes.status === 409,
      `Booking inside buffer window (10:30) must fail with 409, got ${bufferCollideRes.status}`
    );
    console.log("  ✓ 7: Buffer window blocks 10:30 in both /slots and /bookings (409)\n");

    // -----------------------------------------------------------------------
    // 8. Duplicate Idempotency Key
    // -----------------------------------------------------------------------
    console.log("--- 8. Duplicate Idempotency Key Protection ---");
    const dupIdemRes = await createPublicBooking(
      new NextRequest("http://localhost:3000/api/v1/public/bookings", {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          serviceId: svcCut.slug,
          date: tuesdayDate,
          startTime: "11:00",
          staffId: testStaffPrimary._id.toString(),
          customerName: "Riya Sharma",
          customerPhone: phone1,
          idempotencyKey: idem1, // same key!
        }),
      })
    );
    const dupIdemJson = await dupIdemRes.json();
    assert(
      dupIdemRes.status === 409 && dupIdemJson.error?.code === "DUPLICATE_BOOKING",
      `Duplicate idempotencyKey must return 409 DUPLICATE_BOOKING, got ${dupIdemRes.status}`
    );
    assert(
      (await Appointment.countDocuments({ idempotencyKey: idem1 })) === 1,
      "Only 1 Appointment document may exist for duplicate idempotencyKey"
    );
    console.log("  ✓ 8: Duplicate idempotencyKey returns 409 without creating second booking\n");

    // -----------------------------------------------------------------------
    // 2 & 3. Multi-Service + Add-On Booking, Consent Omitted = PENDING
    // -----------------------------------------------------------------------
    console.log("--- 2 & 3. Multi-Service + Add-On Booking & No Inferred Consent ---");
    const phone2 = `98${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    testPhones.push(phone2);

    // Expect: svcCut (30m, Rs 500) + svcFacial (45m, buffer 15m, Rs 1500) + addOnHairWash (15m, Rs 250)
    // Total duration = 90 mins; Buffer = 15 mins; Total = Rs 2250
    const multiRes = await createPublicBooking(
      new NextRequest("http://localhost:3000/api/v1/public/bookings", {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          serviceIds: [svcCut.slug, svcFacial._id.toString()],
          addOnIds: [addOnHairWash.slug!],
          date: tuesdayDate,
          startTime: "11:00",
          staffId: testStaffPrimary._id.toString(),
          customerName: "Ananya Kapoor",
          customerPhone: phone2,
          // whatsappOptIn omitted -> MUST stay PENDING (no inferred consent!)
          idempotencyKey: `idem_multi_${suffix}`,
        }),
      })
    );
    const multiJson = await multiRes.json();
    assert(multiRes.status === 201, `Multi-service booking failed: ${JSON.stringify(multiJson)}`);
    assert(
      multiJson.data.durationMinutes === 90 &&
        multiJson.data.bufferTimeMinutes === 15 &&
        multiJson.data.totalAmount === 2250 &&
        multiJson.data.endTime === "12:30" &&
        multiJson.data.services.length === 2 &&
        multiJson.data.addOns.length === 1,
      `Multi-service totals/durations mismatch: ${JSON.stringify(multiJson.data)}`
    );

    const apt2 = await Appointment.findOne({ bookingReference: multiJson.data.bookingReference });
    createdAppointmentIds.push(apt2!._id);
    if (apt2?.customerId) createdCustomerIds.push(apt2.customerId);

    const cust2 = await Customer.findById(apt2!.customerId);
    assert(
      cust2?.whatsappConsent === "PENDING" && !cust2.consentEvidence,
      "Omitting whatsappOptIn must NOT infer CONSENTED status"
    );

    // Verify CRM appointments, dashboard, and WhatsApp log reflect combined services & IST time
    const crmAptsRes = await getCrmAppointments(
      new NextRequest(`http://localhost:3000/api/crm/appointments?date=${tuesdayDate}`)
    );
    const crmAptsJson = await crmAptsRes.json();
    const matchedMulti = crmAptsJson.data.appointments.find(
      (a: any) => a.reference === multiJson.data.bookingReference
    );
    assert(
      matchedMulti &&
        matchedMulti.durationMinutes === 90 &&
        matchedMulti.price === 2250 &&
        matchedMulti.invoiceItems.length === 3 &&
        matchedMulti.serviceName.includes(svcCut.name) &&
        matchedMulti.serviceName.includes(svcFacial.name),
      "CRM appointments API must expose multi-service summary & 3 invoice line items"
    );

    const dashRes = await getCrmDashboard(
      new NextRequest(`http://localhost:3000/api/crm/dashboard?date=${tuesdayDate}`)
    );
    const dashJson = await dashRes.json();
    assert(
      dashRes.status === 200 &&
        dashJson.data.appointments.some((a: any) => a.reference === multiJson.data.bookingReference),
      "CRM Dashboard must display multi-service online booking"
    );

    // Invalid category add-on must be rejected cleanly with 400
    const badAddOnRes = await createPublicBooking(
      new NextRequest("http://localhost:3000/api/v1/public/bookings", {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          serviceIds: [svcCut.slug],
          addOnIds: [addOnNailsOnly.slug!],
          date: tuesdayDate,
          startTime: "15:00",
          staffId: testStaffPrimary._id.toString(),
          customerName: "Bad Addon Test",
          customerPhone: phone2,
        }),
      })
    );
    assert(badAddOnRes.status === 400, `Cross-category add-on must return 400, got ${badAddOnRes.status}`);
    console.log("  ✓ 2 & 3: Multi-service + add-on pricing, duration, CRM views & PENDING consent verified\n");

    // -----------------------------------------------------------------------
    // 5 & 6 & 11. Past Slot, Staff Unavailable, Invalid Service & Phone, Monday Closed
    // -----------------------------------------------------------------------
    console.log("--- 5, 6 & 11. Timezone Past Slots, Staff Unavailability, Validation ---");
    // Deterministic past-slot check in IST (14:00 IST reference trying to book 12:00 IST)
    let pastSlotBlocked = false;
    try {
      await validateSlotForBooking({
        date: tuesdayDate,
        startTime: "12:00",
        serviceObjectIds: [svcCut._id],
        serviceDurationMinutes: 30,
        bufferTimeMinutes: 10,
        staffId: testStaffPrimary._id.toString(),
        referenceNow: parseKolkataDateTime(tuesdayDate, "14:00"),
      });
    } catch (err: any) {
      pastSlotBlocked = err.status === 400 && err.code === "PAST_TIME_SLOT";
    }
    assert(pastSlotBlocked, "Same-day past time slot in Asia/Kolkata must fail with 400 PAST_TIME_SLOT");

    // Past date HTTP check
    const pastDateRes = await createPublicBooking(
      new NextRequest("http://localhost:3000/api/v1/public/bookings", {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          serviceId: svcCut.slug,
          date: yesterdayDate,
          startTime: "11:00",
          customerName: "Past Date Guest",
          customerPhone: "9833300011",
        }),
      })
    );
    assert(pastDateRes.status === 400, `Past date must return 400, got ${pastDateRes.status}`);

    // Monday closed salon check
    const mondayRes = await createPublicBooking(
      new NextRequest("http://localhost:3000/api/v1/public/bookings", {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          serviceId: svcCut.slug,
          date: mondayDate,
          startTime: "11:00",
          staffId: testStaffPrimary._id.toString(),
          customerName: "Monday Client",
          customerPhone: "9833300012",
        }),
      })
    );
    assert(mondayRes.status === 409, `Closed Monday booking must return 409, got ${mondayRes.status}`);

    // Staff off-day & specialty mismatch rejections
    const offDayStaffRes = await createPublicBooking(
      new NextRequest("http://localhost:3000/api/v1/public/bookings", {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          serviceId: svcCut.slug,
          date: tuesdayDate,
          startTime: "13:00",
          staffId: testStaffLimited._id.toString(), // unavailable on Tuesdays
          customerName: "Offday Test",
          customerPhone: "9833300013",
        }),
      })
    );
    assert(offDayStaffRes.status === 409, "Staff not working on requested day must return 409");

    const specialtyMismatchRes = await createPublicBooking(
      new NextRequest("http://localhost:3000/api/v1/public/bookings", {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          serviceId: svcFacial.slug, // Stylist HairOnly lacks facial specialty
          date: wednesdayDate,
          startTime: "11:30",
          staffId: testStaffLimited._id.toString(),
          customerName: "Specialty Mismatch",
          customerPhone: "9833300014",
        }),
      })
    );
    assert(specialtyMismatchRes.status === 409, "Staff specialty mismatch must return 409");

    // Invalid / inactive service -> 404 (not 500!)
    const badSvcRes = await createPublicBooking(
      new NextRequest("http://localhost:3000/api/v1/public/bookings", {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          serviceId: "non-existent-slug-check",
          date: wednesdayDate,
          startTime: "11:00",
          customerName: "Invalid Svc",
          customerPhone: "9833300015",
        }),
      })
    );
    assert(badSvcRes.status === 404, `Unknown service slug must return 404, got ${badSvcRes.status}`);

    const inactiveSvcRes = await createPublicBooking(
      new NextRequest("http://localhost:3000/api/v1/public/bookings", {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          serviceId: svcInactive._id.toString(),
          date: wednesdayDate,
          startTime: "11:00",
          customerName: "Inactive Svc",
          customerPhone: "9833300016",
        }),
      })
    );
    assert(inactiveSvcRes.status === 404, `Inactive service must return 404, got ${inactiveSvcRes.status}`);

    // Invalid Indian phone -> 400 / 422 (not 500!)
    const badPhoneRes = await createPublicBooking(
      new NextRequest("http://localhost:3000/api/v1/public/bookings", {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          serviceId: svcCut.slug,
          date: wednesdayDate,
          startTime: "11:00",
          customerName: "Bad Phone",
          customerPhone: "1234567890", // doesn't start with 6-9
        }),
      })
    );
    assert(badPhoneRes.status === 400 || badPhoneRes.status === 422, `Invalid Indian phone must return 400/422, got ${badPhoneRes.status}`);
    console.log("  ✓ 5, 6 & 11: IST past slots, closed Mondays, staff unavailability, & validation codes verified\n");

    // -----------------------------------------------------------------------
    // 9 & 10. Concurrent Booking Collision & Customer Duplicate Race
    // -----------------------------------------------------------------------
    console.log("--- 9 & 10. Concurrent Slot Race & Customer Duplicate Creation Race ---");
    const racePhone = `98${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    testPhones.push(racePhone);

    const concurrentRequests = Array.from({ length: 5 }, (_, idx) =>
      createPublicBooking(
        new NextRequest("http://localhost:3000/api/v1/public/bookings", {
          method: "POST",
          headers: { "x-forwarded-for": `203.0.113.${80 + idx}`, "content-type": "application/json" },
          body: JSON.stringify({
            serviceId: svcCut.slug,
            date: wednesdayDate,
            startTime: "16:00",
            staffId: testStaffPrimary._id.toString(),
            customerName: `Race Guest ${idx}`,
            customerPhone: racePhone,
            idempotencyKey: `idem_race_${idx}_${suffix}`,
          }),
        })
      )
    );
    const raceResponses = await Promise.all(concurrentRequests);
    const statuses = raceResponses.map((r) => r.status);
    const winners = statuses.filter((s) => s === 201).length;
    const conflicts = statuses.filter((s) => s === 409).length;
    assert(winners === 1 && conflicts === 4, `Expected 1 winner & 4 409s, got ${JSON.stringify(statuses)}`);

    const racedCustCount = await Customer.countDocuments({ phone: racePhone });
    assert(racedCustCount === 1, `Concurrent requests for new phone created ${racedCustCount} customers instead of 1`);
    const racedCust = await Customer.findOne({ phone: racePhone });
    if (racedCust) createdCustomerIds.push(racedCust._id);
    const racedApt = await Appointment.findOne({ customerId: racedCust?._id, date: wednesdayDate, startTime: "16:00" });
    if (racedApt) createdAppointmentIds.push(racedApt._id);
    console.log("  ✓ 9 & 10: 5 concurrent bookings -> 1 winner, 4 atomic 409s, 1 Customer record\n");

    // -----------------------------------------------------------------------
    // 12, 13 & 14. Management Token Verification, Cancellation & Rescheduling
    // -----------------------------------------------------------------------
    console.log("--- 12, 13 & 14. Token Verification, Cancel, and Reschedule ---");
    // Missing token -> 401
    const noTokRes = await getPublicBookingByRef(
      new NextRequest(`http://localhost:3000/api/v1/public/bookings/${ref1}`),
      { params: { reference: ref1 } }
    );
    assert(noTokRes.status === 401, `GET without token must return 401, got ${noTokRes.status}`);

    // Wrong token -> 403
    const badTokRes = await getPublicBookingByRef(
      new NextRequest(`http://localhost:3000/api/v1/public/bookings/${ref1}?t=wrong_token_value_here`),
      { params: { reference: ref1 } }
    );
    assert(badTokRes.status === 403, `GET with wrong token must return 403, got ${badTokRes.status}`);

    // Valid token -> 200
    const okTokRes = await getPublicBookingByRef(
      new NextRequest(`http://localhost:3000/api/v1/public/bookings/${ref1}?t=${encodeURIComponent(token1)}`),
      { params: { reference: ref1 } }
    );
    assert(okTokRes.status === 200, `GET with valid token must return 200, got ${okTokRes.status}`);
    const okTokJson = await okTokRes.json();
    assert(!okTokJson.data.manageToken && !okTokJson.data.publicTokenHash, "GET must never re-expose token or hash");

    // Invalid token rejected on reschedule & cancel
    const badReschedTok = await reschedulePublicBooking(
      new NextRequest(`http://localhost:3000/api/v1/public/bookings/${ref1}/reschedule`, {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({ token: "wrong_token_abc123", date: wednesdayDate, startTime: "12:00" }),
      }),
      { params: { reference: ref1 } }
    );
    assert(badReschedTok.status === 403, "Reschedule with wrong token must fail with 403");

    // Valid reschedule -> moves slot from Tuesday 10:00 to Tuesday 14:00 (still on primary staff)
    const reschedOk = await reschedulePublicBooking(
      new NextRequest(`http://localhost:3000/api/v1/public/bookings/${ref1}/reschedule`, {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          token: token1,
          date: tuesdayDate,
          startTime: "14:00",
        }),
      }),
      { params: { reference: ref1 } }
    );
    const reschedJson = await reschedOk.json();
    assert(
      reschedOk.status === 200 && reschedJson.data.startTime === "14:00" && reschedJson.data.endTime === "14:30",
      `Valid reschedule failed: ${JSON.stringify(reschedJson)}`
    );

    // Idempotent reschedule retry returns 200 alreadyScheduled=true
    const reschedIdem = await reschedulePublicBooking(
      new NextRequest(`http://localhost:3000/api/v1/public/bookings/${ref1}/reschedule`, {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({
          token: token1,
          date: tuesdayDate,
          startTime: "14:00",
        }),
      }),
      { params: { reference: ref1 } }
    );
    const reschedIdemJson = await reschedIdem.json();
    assert(reschedIdem.status === 200 && reschedIdemJson.data.alreadyScheduled === true, "Reschedule retry must be idempotent");

    // Previous Tuesday 10:00 slot is now FREE after reschedule!
    const slotsAfterMove = await getPublicSlots(
      new NextRequest(
        `http://localhost:3000/api/v1/public/slots?serviceIds=${svcCut.slug}&date=${tuesdayDate}&staffId=${testStaffPrimary._id.toString()}`,
        { headers: reqHeaders }
      )
    );
    const slotsAfterMoveJson = await slotsAfterMove.json();
    assert(slotsAfterMoveJson.data.availableSlots.includes("10:00"), "Old Tuesday 10:00 slot must be freed after reschedule");

    // Valid cancel & idempotent retry
    const cancelOk = await cancelPublicBooking(
      new NextRequest(`http://localhost:3000/api/v1/public/bookings/${ref1}/cancel`, {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({ token: token1 }),
      }),
      { params: { reference: ref1 } }
    );
    const cancelJson = await cancelOk.json();
    assert(cancelOk.status === 200 && cancelJson.data.status === "CANCELLED", "Cancel must set CANCELLED");

    const aptAfterCancel = await Appointment.findById(apt1!._id);
    assert(aptAfterCancel?.slotLocks.length === 0, "Cancelled appointment must clear slotLocks");

    const cancelRepeat = await cancelPublicBooking(
      new NextRequest(`http://localhost:3000/api/v1/public/bookings/${ref1}/cancel`, {
        method: "POST",
        headers: { ...reqHeaders, "content-type": "application/json" },
        body: JSON.stringify({ token: token1 }),
      }),
      { params: { reference: ref1 } }
    );
    const cancelRepeatJson = await cancelRepeat.json();
    assert(
      cancelRepeat.status === 200 && cancelRepeatJson.data.alreadyCancelled === true,
      "Repeated cancel must be idempotent"
    );
    console.log("  ✓ 12, 13 & 14: Token auth, reschedule, slot lock release & idempotent cancel verified\n");

    // -----------------------------------------------------------------------
    // 15. Legacy Single-Service Appointment Backward Compatibility
    // -----------------------------------------------------------------------
    console.log("--- 15. Existing Legacy Appointment Backward Compatibility ---");
    const legacyRef = `TK-LEG-${Math.floor(100000 + Math.random() * 900000)}`;
    const legacyApt = await Appointment.create({
      bookingReference: legacyRef,
      customerId: cust1!._id,
      serviceId: svcCut._id,
      staffId: testStaffPrimary._id,
      date: wednesdayDate,
      startTime: "18:00",
      endTime: "18:30",
      startAt: parseKolkataDateTime(wednesdayDate, "18:00"),
      endAt: parseKolkataDateTime(wednesdayDate, "18:30"),
      slotLocks: [],
      status: "CONFIRMED",
      source: "WALK_IN",
      price: 500,
    });
    createdAppointmentIds.push(legacyApt._id);

    const populatedLegacy = await Appointment.findById(legacyApt._id)
      .populate("serviceId", "name durationMinutes bufferTimeMinutes price category")
      .lean();
    const legacySummary = resolveAppointmentSummary(populatedLegacy);
    assert(
      legacySummary.serviceName === svcCut.name &&
        legacySummary.durationMinutes === 30 &&
        legacySummary.totalAmount === 500 &&
        legacySummary.invoiceItems.length === 1,
      "Legacy appointment without services[] must resolve identically"
    );

    const custDetailRes = await getCrmCustomerDetail(
      new NextRequest(`http://localhost:3000/api/crm/customers/${cust1!._id.toString()}`),
      { params: { id: cust1!._id.toString() } }
    );
    assert(custDetailRes.status === 200, "Customer detail API must handle both legacy & multi-service appointments");

    // Multi-service appointment invoice compatibility check
    const invNumber = `INV-TEST-${Date.now()}`;
    const multiInvoice = await Invoice.create({
      invoiceNumber: invNumber,
      customerId: cust2!._id,
      appointmentId: apt2!._id,
      items: matchedMulti.invoiceItems.map((it: any) => ({
        ...it,
        amount: it.quantity * it.unitPrice,
      })),
      subtotal: 2250,
      discount: 0,
      discountType: "FLAT",
      discountValue: 0,
      taxRate: 0,
      taxAmount: 0,
      total: 2250,
      paidAmount: 2250,
      balanceAmount: 0,
      paymentStatus: "PAID",
      paymentMethod: "UPI",
      secureAccessToken: crypto.randomBytes(16).toString("hex"),
    });
    createdInvoiceIds.push(multiInvoice._id);
    assert(multiInvoice.items.length === 3 && multiInvoice.total === 2250, "Invoice persists 3 multi-service/addon items");

    console.log("  ✓ 15: Legacy appointments, customer profile & multi-service invoicing backward-compatible\n");

    console.log("=================================================================");
    console.log(" ALL DAY 1 INTEGRATION & HARDENING TESTS PASSED (100%)");
    console.log("=================================================================");
  } finally {
    delete (global as any).__TEST_AUTH_USER__;
    if (prevSim === undefined) delete process.env.WHATSAPP_SIMULATION_MODE;
    else process.env.WHATSAPP_SIMULATION_MODE = prevSim;
    if (prevTestAuth === undefined) delete process.env.ALLOW_TEST_AUTH;
    else process.env.ALLOW_TEST_AUTH = prevTestAuth;

    // Clean up test records cleanly without affecting real/existing data
    if (createdInvoiceIds.length) {
      await Invoice.deleteMany({ _id: { $in: createdInvoiceIds } });
    }
    if (createdAppointmentIds.length) {
      await WhatsAppScheduledJob.deleteMany({ appointmentId: { $in: createdAppointmentIds } });
      await WhatsAppMessageLog.deleteMany({ appointmentId: { $in: createdAppointmentIds } });
      await Appointment.deleteMany({ _id: { $in: createdAppointmentIds } });
    }
    if (createdCustomerIds.length) {
      await Customer.deleteMany({ _id: { $in: createdCustomerIds } });
    }
    if (createdStaffIds.length) {
      await Staff.deleteMany({ _id: { $in: createdStaffIds } });
    }
    if (createdServiceIds.length) {
      await Service.deleteMany({ _id: { $in: createdServiceIds } });
    }
    await mongoose.connection.collection("ratelimit_buckets").deleteMany({
      _id: { $regex: /^rl:.*203\.0\.113\./ } as any,
    });
    await Counter.deleteMany({ _id: /^INV-TEST-/ });

    await mongoose.disconnect();
  }
}

runDay1Tests().catch((err) => {
  console.error("❌ DAY 1 TEST SUITE FAILED:", err);
  process.exit(1);
});
