import crypto from "crypto";
import mongoose from "mongoose";
import { Service } from "../lib/db/models/Service";
import { Staff } from "../lib/db/models/Staff";
import { Customer } from "../lib/db/models/Customer";
import { Appointment, generateSlotLockTokens } from "../lib/db/models/Appointment";
import { Invoice } from "../lib/db/models/Invoice";
import { WhatsAppMessageLog } from "../lib/db/models/WhatsAppMessageLog";
import { SavedAudienceSegment } from "../lib/db/models/SavedAudienceSegment";
import { validateSeedDatabaseTarget } from "../lib/db/seed-safety";

function getTodayISTDateStr(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

function buildDateTimeIST(dateStr: string, timeStr: string): Date {
  return new Date(`${dateStr}T${timeStr}:00+05:30`);
}

async function seedDemoShowcaseData() {
  const target = validateSeedDatabaseTarget(process.env.MONGODB_URI, {
    allowLocalFallback: true,
  });

  console.log(
    `Connecting to MongoDB (${target.isLocalhost ? "localhost" : target.host}, db: ${target.dbName}) for synthetic demo showcase data...`
  );
  await mongoose.connect(target.uri, {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
  });

  const today = getTodayISTDateStr();

  // 1. Ensure Services & Staff exist
  const services = await Service.find({ isActive: true }).lean();
  const staffMembers = await Staff.find({ isActive: true }).lean();
  if (services.length === 0 || staffMembers.length === 0) {
    throw new Error(
      "Run `npm run seed:data` before `npm run seed:demo` so base services and staff exist."
    );
  }

  const haircutService = services.find((s) => s.name.includes("Haircut")) || services[0];
  const facialService = services.find((s) => s.name.includes("Facial")) || services[0];
  const spaService = services.find((s) => s.name.includes("Spa") || s.name.includes("Keratin")) || services[0];
  const stylistPriya = staffMembers.find((s) => s.name.includes("Priya")) || staffMembers[0];
  const stylistAman = staffMembers.find((s) => s.name.includes("Aman")) || staffMembers[0];
  const stylistNeha = staffMembers.find((s) => s.name.includes("Neha")) || staffMembers[0];

  // 2. Synthetic Customers (reserved clearly fictional 900001xxxx series)
  const syntheticCustomers = [
    {
      name: "Ananya Kapoor (Demo)",
      phone: "9000010001",
      email: "ananya.demo@example.invalid",
      gender: "FEMALE" as const,
      status: "VIP" as const,
      whatsappConsent: "CONSENTED" as const,
      whatsappConsentSource: "CRM_MANUAL" as const,
      whatsappConsentUpdatedAt: new Date(),
      consentEvidence: {
        evidenceType: "WRITTEN_FORM" as const,
        referenceId: "DEMO-CONSENT-001",
        notes: "Synthetic demo opt-in record",
        recordedBy: "demo-seed",
        recordedAt: new Date(),
      },
      tags: ["VIP", "Bridal", "Demo"],
      totalVisits: 6,
      totalSpend: 14500,
      lastVisitAt: new Date(),
      address: "Demo Sector 1, Solan",
      notes: "Prefers sulphate-free hair care (Synthetic demo record).",
    },
    {
      name: "Rohan Mehta (Demo)",
      phone: "9000010002",
      email: "rohan.demo@example.invalid",
      gender: "MALE" as const,
      status: "ACTIVE" as const,
      whatsappConsent: "CONSENTED" as const,
      whatsappConsentSource: "WEB_BOOKING" as const,
      whatsappConsentUpdatedAt: new Date(),
      consentEvidence: {
        evidenceType: "DIGITAL_CHECKBOX" as const,
        referenceId: "DEMO-WEB-102",
        notes: "Online booking demo consent",
        recordedBy: "demo-seed",
        recordedAt: new Date(),
      },
      tags: ["Haircut", "Demo"],
      totalVisits: 3,
      totalSpend: 2550,
      lastVisitAt: new Date(),
    },
    {
      name: "Meera Thakur (Demo)",
      phone: "9000010003",
      email: "meera.demo@example.invalid",
      gender: "FEMALE" as const,
      status: "ACTIVE" as const,
      whatsappConsent: "PENDING" as const,
      whatsappConsentSource: "CRM_MANUAL" as const,
      tags: ["Facial", "Demo"],
      totalVisits: 1,
      totalSpend: 3200,
      lastVisitAt: new Date(Date.now() - 35 * 24 * 60 * 60 * 1000),
    },
    {
      name: "Kabir Verma (Demo)",
      phone: "9000010004",
      gender: "MALE" as const,
      status: "ACTIVE" as const,
      whatsappConsent: "OPTED_OUT" as const,
      whatsappConsentSource: "WHATSAPP_INBOUND" as const,
      whatsappConsentUpdatedAt: new Date(),
      tags: ["Demo"],
      totalVisits: 2,
      totalSpend: 1700,
      notes: "Opted out via simulated STOP reply.",
    },
    {
      name: "Simran Gill (Demo)",
      phone: "9000010005",
      email: "simran.demo@example.invalid",
      gender: "FEMALE" as const,
      status: "VIP" as const,
      whatsappConsent: "CONSENTED" as const,
      whatsappConsentSource: "CRM_MANUAL" as const,
      whatsappConsentUpdatedAt: new Date(),
      consentEvidence: {
        evidenceType: "WRITTEN_FORM" as const,
        referenceId: "DEMO-CONSENT-005",
        notes: "Synthetic demo opt-in record",
        recordedBy: "demo-seed",
        recordedAt: new Date(),
      },
      tags: ["VIP", "Keratin", "Demo"],
      totalVisits: 4,
      totalSpend: 11800,
      lastVisitAt: new Date(Date.now() - 48 * 24 * 60 * 60 * 1000),
    },
  ];

  const customerMap = new Map<string, any>();
  for (const c of syntheticCustomers) {
    const doc = await Customer.findOneAndUpdate(
      { phone: c.phone },
      { $setOnInsert: c },
      { upsert: true, new: true }
    );
    customerMap.set(c.phone, doc);
  }
  console.log(`✅ Ensured ${customerMap.size} synthetic demo customers.`);

  // 3. Synthetic Appointments for Today (IST)
  const demoAppointments = [
    {
      bookingReference: "TK-DEMO-1001",
      customer: customerMap.get("9000010001"),
      service: facialService,
      staff: stylistNeha,
      startTime: "10:30",
      endTime: "11:45",
      status: "COMPLETED" as const,
      source: "WALK_IN" as const,
      notes: "Synthetic completed bridal facial demo",
    },
    {
      bookingReference: "TK-DEMO-1002",
      customer: customerMap.get("9000010002"),
      service: haircutService,
      staff: stylistAman,
      startTime: "12:00",
      endTime: "12:45",
      status: "IN_SERVICE" as const,
      source: "ONLINE_BOOKING" as const,
      notes: "Synthetic active in-chair haircut demo",
    },
    {
      bookingReference: "TK-DEMO-1003",
      customer: customerMap.get("9000010005"),
      service: spaService,
      staff: stylistPriya,
      startTime: "14:00",
      endTime: "16:00",
      status: "CONFIRMED" as const,
      source: "PHONE_BOOKING" as const,
      notes: "Synthetic afternoon scheduled appointment",
    },
  ];

  const appointmentMap = new Map<string, any>();
  for (const a of demoAppointments) {
    let existing = await Appointment.findOne({ bookingReference: a.bookingReference });
    if (!existing) {
      const slotLocks = generateSlotLockTokens(
        today,
        a.staff._id.toString(),
        a.startTime,
        a.endTime
      );
      existing = await Appointment.create({
        bookingReference: a.bookingReference,
        customerId: a.customer._id,
        serviceId: a.service._id,
        staffId: a.staff._id,
        date: today,
        startTime: a.startTime,
        endTime: a.endTime,
        startAt: buildDateTimeIST(today, a.startTime),
        endAt: buildDateTimeIST(today, a.endTime),
        slotLocks,
        status: a.status,
        source: a.source,
        price: a.service.price,
        notes: a.notes,
        confirmationSentAt: new Date(),
      });
    }
    appointmentMap.set(a.bookingReference, existing);
  }
  console.log(`✅ Ensured ${appointmentMap.size} synthetic demo appointments for ${today}.`);

  // 4. Synthetic Invoices (1 Paid in Full, 1 Partially Paid with Balance Due)
  const completedApt = appointmentMap.get("TK-DEMO-1001");
  const ananya = customerMap.get("9000010001");
  const rohan = customerMap.get("9000010002");

  const demoInvoices = [
    {
      invoiceNumber: "INV-DEMO-0001",
      appointmentId: completedApt?._id,
      customerId: ananya._id,
      items: [
        {
          description: facialService.name,
          serviceId: facialService._id,
          quantity: 1,
          unitPrice: facialService.price,
          amount: facialService.price,
        },
      ],
      subtotal: facialService.price,
      discount: 0,
      discountType: "FLAT" as const,
      discountValue: 0,
      taxRate: 0,
      taxAmount: 0,
      total: facialService.price,
      paidAmount: facialService.price,
      balanceAmount: 0,
      paymentStatus: "PAID" as const,
      paymentMethod: "UPI" as const,
      payments: [
        {
          amount: facialService.price,
          method: "UPI" as const,
          note: "Demo UPI payment",
          recordedAt: new Date(),
          recordedBy: "demo-seed",
        },
      ],
      auditLog: [
        {
          action: "CREATED",
          by: "demo-seed",
          timestamp: new Date(),
          details: "Synthetic demo paid invoice",
        },
      ],
      secureAccessToken: crypto.randomBytes(24).toString("hex"),
      receiptSentAt: new Date(),
      paidAt: new Date(),
    },
    {
      invoiceNumber: "INV-DEMO-0002",
      customerId: rohan._id,
      items: [
        {
          description: haircutService.name,
          serviceId: haircutService._id,
          quantity: 1,
          unitPrice: haircutService.price,
          amount: haircutService.price,
        },
      ],
      subtotal: haircutService.price,
      discount: 0,
      discountType: "FLAT" as const,
      discountValue: 0,
      taxRate: 0,
      taxAmount: 0,
      total: haircutService.price,
      paidAmount: Math.min(400, haircutService.price),
      balanceAmount: Math.max(0, haircutService.price - 400),
      paymentStatus: "PARTIALLY_PAID" as const,
      paymentMethod: "CASH" as const,
      payments: [
        {
          amount: Math.min(400, haircutService.price),
          method: "CASH" as const,
          note: "Demo partial advance",
          recordedAt: new Date(),
          recordedBy: "demo-seed",
        },
      ],
      auditLog: [
        {
          action: "CREATED",
          by: "demo-seed",
          timestamp: new Date(),
          details: "Synthetic demo partial invoice",
        },
      ],
      secureAccessToken: crypto.randomBytes(24).toString("hex"),
    },
  ];

  for (const inv of demoInvoices) {
    await Invoice.findOneAndUpdate(
      { invoiceNumber: inv.invoiceNumber },
      { $setOnInsert: inv },
      { upsert: true, new: true }
    );
  }
  console.log("✅ Ensured synthetic demo invoices (Paid & Partially Paid).");

  // 5. Simulated WhatsApp Message Logs & Sample Audience Segment (zero real sends)
  const simLogs = [
    {
      recipientPhone: "919000010001",
      customerId: ananya._id,
      appointmentId: completedApt?._id,
      direction: "OUTBOUND" as const,
      messageType: "TEMPLATE" as const,
      templateName: "appointment_confirmation",
      parameters: { customerName: ananya.name, bookingReference: "TK-DEMO-1001" },
      status: "READ" as const,
      metaMessageId: "wamid.sim_demo_conf_001",
      idempotencyKey: "demo_seed_msg_001",
      sentAt: new Date(),
      deliveredAt: new Date(),
      readAt: new Date(),
    },
    {
      recipientPhone: "919000010004",
      customerId: customerMap.get("9000010004")._id,
      direction: "OUTBOUND" as const,
      messageType: "TEMPLATE" as const,
      templateName: "promotional_offer",
      status: "FAILED" as const,
      error: {
        code: "CONSENT_OPTED_OUT",
        message: "Customer has explicitly opted out of WhatsApp messaging",
      },
      idempotencyKey: "demo_seed_msg_002",
      failedAt: new Date(),
    },
  ];

  for (const m of simLogs) {
    await WhatsAppMessageLog.findOneAndUpdate(
      { idempotencyKey: m.idempotencyKey },
      { $setOnInsert: m },
      { upsert: true, new: true }
    );
  }

  await SavedAudienceSegment.findOneAndUpdate(
    { name: "Demo VIP Consented Clients" },
    {
      $setOnInsert: {
        name: "Demo VIP Consented Clients",
        description: "Synthetic demo segment matching consented VIP clients.",
        criteria: {
          tags: ["VIP"],
          whatsappConsent: "CONSENTED",
        },
        cachedMatchingCount: 2,
        lastCalculatedAt: new Date(),
      },
    },
    { upsert: true, new: true }
  );

  console.log("✅ Ensured simulated WhatsApp logs & sample audience segment.");
  console.log("ℹ️ Zero real WhatsApp messages were sent.\n");

  await mongoose.disconnect();
}

seedDemoShowcaseData().catch((err) => {
  console.error("❌ Demo data seeding failed:", err.message || err);
  process.exit(1);
});
