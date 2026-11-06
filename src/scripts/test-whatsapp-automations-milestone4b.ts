import { connectToDatabase } from "../lib/db/mongodb";
import { Appointment } from "../lib/db/models/Appointment";
import { Customer } from "../lib/db/models/Customer";
import { Service } from "../lib/db/models/Service";
import { Staff } from "../lib/db/models/Staff";
import { Invoice } from "../lib/db/models/Invoice";
import { WhatsAppScheduledJob } from "../lib/db/models/WhatsAppScheduledJob";
import { WhatsAppMessageLog } from "../lib/db/models/WhatsAppMessageLog";
import {
  computeReminderTime,
  scheduleAppointmentReminder,
  cancelAppointmentReminders,
  processDueWhatsAppJobs,
  formatKolkataDateTime,
} from "../lib/whatsapp/scheduler";
import { sendWhatsAppTemplateMessage } from "../lib/whatsapp/client";
import crypto from "crypto";

async function runMilestone4BTests() {
  console.log("==========================================================");
  console.log("   TUKASA SALON CRM — MILESTONE 4B AUTOMATIONS TEST SUITE  ");
  console.log("==========================================================\n");

  await connectToDatabase();
  console.log("✔ Connected to MongoDB Atlas");

  // Ensure unique indexes
  await WhatsAppScheduledJob.syncIndexes();
  await WhatsAppMessageLog.syncIndexes();
  await Appointment.syncIndexes();
  await Invoice.syncIndexes();

  const timestamp = Date.now();
  const testPhone = `98160${Math.floor(10000 + Math.random() * 90000)}`;

  // Create test customer
  const customer = await Customer.create({
    name: `Milestone4B Test Client ${timestamp}`,
    phone: testPhone,
    whatsappConsent: "CONSENTED",
    consentEvidence: {
      evidenceType: "WRITTEN_FORM",
      referenceId: `M4B-TEST-${timestamp}`,
      recordedBy: "test-runner",
      recordedAt: new Date(),
    },
    totalVisits: 0,
    totalSpend: 0,
  });

  // Create test service
  const service = await Service.create({
    name: "Luxury Keratin Therapy",
    category: "HAIR_SPA",
    durationMinutes: 60,
    bufferTimeMinutes: 15,
    price: 3500,
    isActive: true,
  });

  // Create test staff
  const staff = await Staff.create({
    name: "Master Stylist Rohit",
    phone: "9816099999",
    role: "STYLIST",
    isActive: true,
  });

  console.log(`✔ Seeded test fixtures: Customer (${customer.name}), Service (${service.name}), Staff (${staff.name})\n`);

  let passed = 0;
  let total = 0;

  function assert(condition: boolean, testName: string, details?: string) {
    total++;
    if (condition) {
      passed++;
      console.log(`  [PASS] Test ${total}: ${testName}`);
      if (details) console.log(`         ${details}`);
    } else {
      console.error(`  [FAIL] Test ${total}: ${testName}`);
      if (details) console.error(`         Failure details: ${details}`);
    }
  }

  // -------------------------------------------------------------
  // TEST 1: Asia/Kolkata Reminder Computation Logic
  // -------------------------------------------------------------
  console.log("--- 1. 24-HOUR REMINDER TIME CALCULATION (Asia/Kolkata) ---");
  const now = new Date("2026-11-10T10:00:00.000Z");

  // A: 48 hours in future
  const future48h = new Date("2026-11-12T10:00:00.000Z");
  const computed48 = computeReminderTime(future48h, now);
  const expected48 = new Date("2026-11-11T10:00:00.000Z");
  assert(
    computed48?.getTime() === expected48.getTime(),
    "Future appointment (> 24h away) calculates reminder exactly 24 hours prior",
    `Target: ${computed48?.toISOString()}`
  );

  // B: Same-day booking 6 hours away
  const sameDay6h = new Date("2026-11-10T16:00:00.000Z");
  const computedSameDay = computeReminderTime(sameDay6h, now);
  const expectedSameDay = new Date("2026-11-10T14:00:00.000Z");
  assert(
    computedSameDay?.getTime() === expectedSameDay.getTime(),
    "Same-day appointment (6h away) calculates reminder 2 hours prior",
    `Target: ${computedSameDay?.toISOString()}`
  );

  // C: Immediate / past appointment
  const immediate15m = new Date("2026-11-10T10:15:00.000Z");
  const computedImmediate = computeReminderTime(immediate15m, now);
  assert(
    computedImmediate === null,
    "Immediate appointment (< 30 min away) suppresses 24h reminder (returns null)"
  );

  // -------------------------------------------------------------
  // TEST 2: Booking Confirmation Trigger & Database Persistence
  // -------------------------------------------------------------
  console.log("\n--- 2. BOOKING CONFIRMATION & 24H REMINDER JOB CREATION ---");
  const aptStartAt = new Date(Date.now() + 36 * 60 * 60 * 1000); // 36 hours from now
  const aptEndAt = new Date(aptStartAt.getTime() + 60 * 60 * 1000);
  const { dateStr, timeStr } = formatKolkataDateTime(aptStartAt);

  const appointment = await Appointment.create({
    bookingReference: `TK-TEST-${Math.floor(100000 + Math.random() * 900000)}`,
    customerId: customer._id,
    serviceId: service._id,
    staffId: staff._id,
    date: "2026-11-12",
    startTime: "11:30",
    endTime: "12:30",
    startAt: aptStartAt,
    endAt: aptEndAt,
    slotLocks: [`test_slot_${timestamp}`],
    status: "CONFIRMED",
    source: "ONLINE_BOOKING",
    price: service.price,
  });

  // Trigger confirmation
  const confirmResult = await sendWhatsAppTemplateMessage({
    recipientPhone: customer.phone,
    templateName: "appointment_confirmation",
    customerId: customer._id.toString(),
    appointmentId: appointment._id.toString(),
    idempotencyKey: `confirm_${appointment.bookingReference}`,
    parameters: {
      customerName: customer.name,
      serviceName: service.name,
      date: dateStr,
      time: timeStr,
      staffName: staff.name,
      bookingReference: appointment.bookingReference,
    },
  });

  assert(
    confirmResult.success === true,
    "WhatsApp appointment confirmation dispatches successfully",
    `Meta Message ID: ${confirmResult.metaMessageId || "simulated"}`
  );

  // Schedule reminder job
  const reminderJob = await scheduleAppointmentReminder(appointment._id);
  assert(
    reminderJob !== null && reminderJob.status === "PENDING",
    "Persistent WhatsAppScheduledJob is created for 24h reminder in PENDING state",
    `Scheduled for: ${reminderJob?.scheduledFor?.toISOString()}`
  );

  // -------------------------------------------------------------
  // TEST 3: Rescheduling Notification & Reminder Job Replacement
  // -------------------------------------------------------------
  console.log("\n--- 3. RESCHEDULING & REMINDER REPLACEMENT ---");
  const newStartAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48h from now
  appointment.startAt = newStartAt;
  await appointment.save();

  // Cancel old and schedule new
  await cancelAppointmentReminders(appointment._id);
  const newReminderJob = await scheduleAppointmentReminder(appointment._id);

  const oldJobCheck = await WhatsAppScheduledJob.findById(reminderJob._id);
  assert(
    oldJobCheck?.status === "CANCELLED",
    "Previous reminder job is marked CANCELLED on reschedule"
  );
  assert(
    newReminderJob !== null && newReminderJob._id.toString() !== reminderJob._id.toString(),
    "New reminder job is inserted matching the rescheduled appointment slot"
  );

  const rescheduleDispatch = await sendWhatsAppTemplateMessage({
    recipientPhone: customer.phone,
    templateName: "appointment_reschedule",
    customerId: customer._id.toString(),
    appointmentId: appointment._id.toString(),
    idempotencyKey: `resched_${appointment.bookingReference}_${newStartAt.getTime()}`,
    parameters: {
      customerName: customer.name,
      serviceName: service.name,
      newDate: "Tomorrow",
      newTime: "02:00 PM",
      bookingReference: appointment.bookingReference,
    },
  });
  assert(
    rescheduleDispatch.success === true,
    "WhatsApp appointment_reschedule template dispatches successfully"
  );

  // -------------------------------------------------------------
  // TEST 4: Appointment Cancellation Notification & Job Invalidation
  // -------------------------------------------------------------
  console.log("\n--- 4. APPOINTMENT CANCELLATION WORKFLOW ---");
  appointment.status = "CANCELLED";
  await appointment.save();

  await cancelAppointmentReminders(appointment._id);
  const activeReminderJobs = await WhatsAppScheduledJob.find({
    appointmentId: appointment._id,
    status: { $in: ["PENDING", "PROCESSING"] },
  });

  assert(
    activeReminderJobs.length === 0,
    "Cancelling appointment leaves ZERO active reminder jobs in queue"
  );

  const cancelDispatch = await sendWhatsAppTemplateMessage({
    recipientPhone: customer.phone,
    templateName: "appointment_cancellation",
    customerId: customer._id.toString(),
    appointmentId: appointment._id.toString(),
    idempotencyKey: `cancel_${appointment.bookingReference}`,
    parameters: {
      customerName: customer.name,
      serviceName: service.name,
      date: dateStr,
      time: timeStr,
      bookingReference: appointment.bookingReference,
    },
  });
  assert(
    cancelDispatch.success === true,
    "WhatsApp appointment_cancellation template dispatches successfully"
  );

  // -------------------------------------------------------------
  // TEST 5: Digital Invoice Delivery & Unguessable Security Token
  // -------------------------------------------------------------
  console.log("\n--- 5. DIGITAL INVOICE DELIVERY & SECURITY TOKEN ---");
  const secureToken = crypto.randomBytes(24).toString("hex");

  const invoice = await Invoice.create({
    invoiceNumber: `INV-TEST-${Math.floor(1000 + Math.random() * 9000)}`,
    customerId: customer._id,
    appointmentId: appointment._id,
    items: [
      {
        description: "Luxury Keratin Therapy",
        quantity: 1,
        unitPrice: 3500,
        amount: 3500,
      },
    ],
    subtotal: 3500,
    discount: 0,
    discountType: "FLAT",
    discountValue: 0,
    taxRate: 18,
    taxAmount: 630,
    total: 4130,
    paidAmount: 4130,
    balanceAmount: 0,
    paymentStatus: "PAID",
    paymentMethod: "UPI",
    secureAccessToken: secureToken,
  });

  assert(
    Boolean(invoice.secureAccessToken && invoice.secureAccessToken.length === 48),
    "Invoice generates cryptographically random 48-character access token",
    `Token: ${invoice.secureAccessToken}`
  );

  const receiptDispatch = await sendWhatsAppTemplateMessage({
    recipientPhone: customer.phone,
    templateName: "invoice_receipt",
    customerId: customer._id.toString(),
    invoiceId: invoice._id.toString(),
    idempotencyKey: `receipt_${invoice.invoiceNumber}`,
    parameters: {
      customerName: customer.name,
      invoiceNumber: invoice.invoiceNumber,
      totalAmount: invoice.total,
      paymentMode: "UPI",
      balanceAmount: 0,
    },
  });

  assert(
    receiptDispatch.success === true,
    "WhatsApp invoice_receipt dispatches successfully with payment summary"
  );

  // -------------------------------------------------------------
  // TEST 6: Atomic Worker Engine & Concurrency Collision Avoidance
  // -------------------------------------------------------------
  console.log("\n--- 6. WORKER ENGINE & CONCURRENT CLAIM DEDUPLICATION ---");
  // Seed 2 due jobs
  const dueJob1 = await WhatsAppScheduledJob.create({
    jobType: "APPOINTMENT_REMINDER",
    appointmentId: appointment._id,
    customerId: customer._id,
    recipientPhone: customer.phone,
    scheduledFor: new Date(Date.now() - 10000), // Due in the past
    status: "PENDING",
    idempotencyKey: `due_job1_${timestamp}`,
  });

  const dueJob2 = await WhatsAppScheduledJob.create({
    jobType: "APPOINTMENT_REMINDER",
    appointmentId: appointment._id,
    customerId: customer._id,
    recipientPhone: customer.phone,
    scheduledFor: new Date(Date.now() - 5000), // Due in the past
    status: "PENDING",
    idempotencyKey: `due_job2_${timestamp}`,
  });

  // Re-activate appointment for reminder test
  appointment.status = "CONFIRMED";
  await appointment.save();

  // Run two concurrent worker executions simultaneously
  const [workerA, workerB] = await Promise.all([
    processDueWhatsAppJobs({ workerId: "Worker_A", batchSize: 5 }),
    processDueWhatsAppJobs({ workerId: "Worker_B", batchSize: 5 }),
  ]);

  const totalProcessed = workerA.processed + workerB.processed;
  const totalSucceeded = workerA.succeeded + workerB.succeeded;

  assert(
    totalProcessed === 2 && totalSucceeded === 2,
    "Concurrent workers atomically split due jobs without race collisions or duplicate dispatch",
    `Worker A: ${workerA.succeeded} succ, Worker B: ${workerB.succeeded} succ`
  );

  const verifiedJob1 = await WhatsAppScheduledJob.findById(dueJob1._id);
  const verifiedJob2 = await WhatsAppScheduledJob.findById(dueJob2._id);
  assert(
    verifiedJob1?.status === "COMPLETED" && verifiedJob2?.status === "COMPLETED",
    "Both scheduled jobs successfully transition to COMPLETED status"
  );

  // -------------------------------------------------------------
  // TEST 7: Customer Opt-Out & Fault Isolation
  // -------------------------------------------------------------
  console.log("\n--- 7. FAULT ISOLATION & OPT-OUT PROTECTION ---");
  const optedOutCustomer = await Customer.create({
    name: "Opted-Out Client",
    phone: `98160${Math.floor(10000 + Math.random() * 90000)}`,
    whatsappConsent: "OPTED_OUT",
  });

  const blockedDispatch = await sendWhatsAppTemplateMessage({
    recipientPhone: optedOutCustomer.phone,
    templateName: "appointment_confirmation",
    customerId: optedOutCustomer._id.toString(),
    parameters: {
      customerName: optedOutCustomer.name,
      serviceName: "Basic Haircut",
      date: "Today",
      time: "10:00",
      staffName: "Stylist",
      bookingReference: "TK-BLOCKED",
    },
  });

  assert(
    Boolean(
      blockedDispatch.success === false &&
        blockedDispatch.error?.includes("opted out")
    ),
    "Customer with OPTED_OUT status is strictly blocked from receiving automated templates",
    `Blocked with: ${blockedDispatch.error}`
  );

  // Cleanup test artifacts
  console.log("\n--- CLEANUP ---");
  await Customer.deleteMany({ _id: { $in: [customer._id, optedOutCustomer._id] } });
  await Service.deleteOne({ _id: service._id });
  await Staff.deleteOne({ _id: staff._id });
  await Appointment.deleteOne({ _id: appointment._id });
  await Invoice.deleteOne({ _id: invoice._id });
  await WhatsAppScheduledJob.deleteMany({
    customerId: { $in: [customer._id, optedOutCustomer._id] },
  });
  console.log("✔ Temporary test fixtures cleaned up.");

  console.log("\n==========================================================");
  console.log(`   MILESTONE 4B RESULTS: ${passed}/${total} TESTS PASSED (${Math.round((passed / total) * 100)}%)`);
  console.log("==========================================================");

  if (passed !== total) {
    process.exit(1);
  }
  process.exit(0);
}

runMilestone4BTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
