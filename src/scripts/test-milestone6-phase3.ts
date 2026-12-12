process.env.ALLOW_TEST_AUTH = "true";

import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { connectToDatabase } from "@/lib/db/mongodb";
import { User } from "@/lib/db/models/User";
import { Staff } from "@/lib/db/models/Staff";
import { Service } from "@/lib/db/models/Service";
import { Customer } from "@/lib/db/models/Customer";
import { Invoice } from "@/lib/db/models/Invoice";
import { siteConfig } from "@/config/site";

import { GET as dashboardGet } from "@/app/api/crm/dashboard/route";
import { GET as staffGet, POST as staffPost } from "@/app/api/crm/staff/route";
import { PATCH as staffPatch } from "@/app/api/crm/staff/[id]/route";
import { GET as servicesGet, POST as servicesPost } from "@/app/api/crm/services/route";
import { GET as invoicesGet } from "@/app/api/crm/invoices/route";
import { GET as invoiceByIdGet, PATCH as invoiceByIdPatch } from "@/app/api/crm/invoices/[id]/route";
import { GET as invoicePdfGet } from "@/app/api/crm/invoices/[id]/pdf/route";
import { GET as appointmentsGet, POST as appointmentsPost } from "@/app/api/crm/appointments/route";
import { POST as apptWhatsappPost } from "@/app/api/crm/appointments/[id]/whatsapp/route";
import { GET as whatsappStatusGet } from "@/app/api/crm/whatsapp/status/route";
import { GET as campaignsGet } from "@/app/api/crm/campaigns/route";
import { GET as segmentsGet } from "@/app/api/crm/segments/route";
import { GET as retentionGet } from "@/app/api/crm/retention-rules/route";

function assert(condition: boolean, msg: string): asserts condition {
  if (!condition) {
    throw new Error(`[FAIL] ${msg}`);
  }
}

async function runMilestone6Phase3Tests() {
  console.log("\n================================================================================");
  console.log(" Tukasa Salon CRM — Milestone 6 Phase 3 Role Security & Navigation Test Suite");
  console.log("================================================================================\n");

  await connectToDatabase();
  const suffix = Date.now().toString().slice(-5);
  const hash = await bcrypt.hash("RoleTest2026!", 10);

  const owner = await User.create({
    name: `Owner RoleTest ${suffix}`,
    email: `owner_p3_${suffix}@tukasa.test`,
    passwordHash: hash,
    role: "OWNER",
    status: "ACTIVE",
  });
  const recep = await User.create({
    name: `Receptionist RoleTest ${suffix}`,
    email: `recep_p3_${suffix}@tukasa.test`,
    passwordHash: hash,
    role: "RECEPTIONIST",
    status: "ACTIVE",
  });
  const staffUser = await User.create({
    name: `Staff RoleTest ${suffix}`,
    email: `staff_p3_${suffix}@tukasa.test`,
    passwordHash: hash,
    role: "STAFF",
    status: "ACTIVE",
  });

  const sampleStaff = await Staff.create({
    name: `Stylist P3 ${suffix}`,
    phone: `96100${suffix}`,
    role: "Stylist",
    isActive: true,
  });
  const sampleService = await Service.create({
    name: `Haircut P3 ${suffix}`,
    category: "HAIRCUT",
    durationMinutes: 30,
    bufferTimeMinutes: 5,
    price: 600,
    isActive: true,
  });
  const sampleCustomer = await Customer.create({
    name: `Client P3 ${suffix}`,
    phone: `96200${suffix}`,
    whatsappConsent: "PENDING",
    status: "ACTIVE",
  });
  const sampleInvoice = await Invoice.create({
    invoiceNumber: `INV-TEST-${suffix}`,
    customerId: sampleCustomer._id,
    items: [{ description: "Test Haircut", quantity: 1, unitPrice: 600, amount: 600 }],
    subtotal: 600,
    discount: 0,
    taxRate: 18,
    taxAmount: 108,
    total: 708,
    paidAmount: 0,
    balanceAmount: 708,
    paymentStatus: "UNPAID",
  });

  function setRole(role: "OWNER" | "RECEPTIONIST" | "STAFF" | null) {
    if (!role) {
      (global as any).__TEST_AUTH_USER__ = null;
      return;
    }
    const u = role === "OWNER" ? owner : role === "RECEPTIONIST" ? recep : staffUser;
    (global as any).__TEST_AUTH_USER__ = {
      id: u._id.toString(),
      name: u.name,
      email: u.email,
      role: u.role,
    };
  }

  try {
    // =========================================================================
    // 1. Navigation Matrix Checks (`siteConfig.navigation`)
    // =========================================================================
    console.log("--- TEST SUITE 1: Sidebar Role Navigation Matrix ---");
    const navFor = (role: "OWNER" | "RECEPTIONIST" | "STAFF") =>
      siteConfig.navigation.filter((n) => n.allowedRoles.includes(role)).map((n) => n.href);

    assert(
      navFor("OWNER").length === 8 && navFor("OWNER").includes("/memberships"),
      `OWNER should see 8 nav links including /memberships, got ${navFor("OWNER").length}`
    );
    assert(
      !navFor("RECEPTIONIST").includes("/staff") &&
        navFor("RECEPTIONIST").includes("/memberships") &&
        navFor("RECEPTIONIST").length === 7,
      "RECEPTIONIST must see 7 operational links (including /memberships) and NOT /staff"
    );
    assert(
      navFor("STAFF").length === 2 &&
        navFor("STAFF").includes("/dashboard") &&
        navFor("STAFF").includes("/appointments"),
      `STAFF must only see /dashboard and /appointments, got ${JSON.stringify(navFor("STAFF"))}`
    );
    console.log("  ✓ 1A: Navigation items match OWNER (8), RECEPTIONIST (7), STAFF (2)");

    // =========================================================================
    // 2. Staff Administration Endpoints (OWNER vs RECEPTIONIST vs STAFF)
    // =========================================================================
    console.log("\n--- TEST SUITE 2: Staff Administration API Authorization ---");

    setRole("OWNER");
    assert((await staffGet()).status === 200, "OWNER can GET /api/crm/staff");
    assert(
      (
        await staffPatch(
          new NextRequest(`http://localhost:3000/api/crm/staff/${sampleStaff._id}`, {
            method: "PATCH",
            body: JSON.stringify({ role: "Lead Stylist" }),
          }),
          { params: { id: sampleStaff._id.toString() } }
        )
      ).status === 200,
      "OWNER can PATCH /api/crm/staff/[id]"
    );

    setRole("RECEPTIONIST");
    assert(
      (await staffGet()).status === 200,
      "RECEPTIONIST can GET /api/crm/staff (for booking stylist dropdown)"
    );
    assert(
      (
        await staffPost(
          new NextRequest("http://localhost:3000/api/crm/staff", {
            method: "POST",
            body: JSON.stringify({ name: "Unauth", phone: "9800012345" }),
          })
        )
      ).status === 403,
      "RECEPTIONIST blocked 403 on POST /api/crm/staff"
    );
    assert(
      (
        await staffPatch(
          new NextRequest(`http://localhost:3000/api/crm/staff/${sampleStaff._id}`, {
            method: "PATCH",
            body: JSON.stringify({ isActive: false }),
          }),
          { params: { id: sampleStaff._id.toString() } }
        )
      ).status === 403,
      "RECEPTIONIST blocked 403 on PATCH /api/crm/staff/[id]"
    );

    setRole("STAFF");
    assert(
      (await staffGet()).status === 403,
      "STAFF blocked 403 on GET /api/crm/staff"
    );
    assert(
      (
        await staffPost(
          new NextRequest("http://localhost:3000/api/crm/staff", {
            method: "POST",
            body: JSON.stringify({ name: "Unauth", phone: "9800012345" }),
          })
        )
      ).status === 403,
      "STAFF blocked 403 on POST /api/crm/staff"
    );
    console.log("  ✓ 2A: Staff endpoints enforce OWNER-only writes & STAFF read rejection");

    // =========================================================================
    // 3. Financial & Dashboard Consistency
    // =========================================================================
    console.log("\n--- TEST SUITE 3: Dashboard Financials & Invoice Endpoints ---");

    setRole("OWNER");
    const ownerDashRes = await dashboardGet(new NextRequest("http://localhost:3000/api/crm/dashboard"));
    const ownerDashJson = await ownerDashRes.json();
    assert(ownerDashRes.status === 200 && !!ownerDashJson.data.metrics.collections, "OWNER receives dashboard collections");

    setRole("RECEPTIONIST");
    const recepDashRes = await dashboardGet(new NextRequest("http://localhost:3000/api/crm/dashboard"));
    const recepDashJson = await recepDashRes.json();
    assert(recepDashRes.status === 200 && !!recepDashJson.data.metrics.collections, "RECEPTIONIST receives dashboard collections");

    const recepRefundRes = await invoiceByIdPatch(
      new NextRequest(`http://localhost:3000/api/crm/invoices/${sampleInvoice._id}`, {
        method: "PATCH",
        body: JSON.stringify({ paymentStatus: "REFUNDED" }),
      }),
      { params: { id: sampleInvoice._id.toString() } }
    );
    assert(recepRefundRes.status === 403, `RECEPTIONIST must get 403 on REFUNDED, got ${recepRefundRes.status}`);

    setRole("STAFF");
    const staffDashRes = await dashboardGet(new NextRequest("http://localhost:3000/api/crm/dashboard"));
    const staffDashJson = await staffDashRes.json();
    assert(
      staffDashRes.status === 200 && staffDashJson.data.metrics.collections === undefined,
      "STAFF dashboard response must omit daily financial collections"
    );
    assert(
      (await invoicesGet(new NextRequest("http://localhost:3000/api/crm/invoices"))).status === 403,
      "STAFF blocked 403 on GET /api/crm/invoices"
    );
    assert(
      (
        await invoiceByIdGet(
          new NextRequest(`http://localhost:3000/api/crm/invoices/${sampleInvoice._id}`),
          { params: { id: sampleInvoice._id.toString() } }
        )
      ).status === 403,
      "STAFF blocked 403 on GET /api/crm/invoices/[id]"
    );
    assert(
      (
        await invoicePdfGet(
          new NextRequest(`http://localhost:3000/api/crm/invoices/${sampleInvoice._id}/pdf`),
          { params: { id: sampleInvoice._id.toString() } }
        )
      ).status === 403,
      "STAFF blocked 403 on GET /api/crm/invoices/[id]/pdf"
    );
    console.log("  ✓ 3A: Financial collections, invoice details, PDFs, and refunds strictly gated");

    // =========================================================================
    // 4. Appointments, Services, WhatsApp & Marketing Endpoints by Role
    // =========================================================================
    console.log("\n--- TEST SUITE 4: Operational & Marketing Endpoint Matrix ---");

    setRole("STAFF");
    assert(
      (await appointmentsGet(new NextRequest("http://localhost:3000/api/crm/appointments"))).status === 200,
      "STAFF can view appointments schedule"
    );
    assert(
      (
        await appointmentsPost(
          new NextRequest("http://localhost:3000/api/crm/appointments", {
            method: "POST",
            body: JSON.stringify({
              serviceId: sampleService._id.toString(),
              date: "2027-02-01",
              startTime: "10:00",
              customerId: sampleCustomer._id.toString(),
            }),
          })
        )
      ).status === 403,
      "STAFF blocked 403 on POST /api/crm/appointments"
    );
    assert(
      (
        await apptWhatsappPost(
          new NextRequest("http://localhost:3000/api/crm/appointments/000000000000000000000000/whatsapp", {
            method: "POST",
            body: JSON.stringify({ action: "CONFIRMATION" }),
          }),
          { params: { id: "000000000000000000000000" } }
        )
      ).status === 403,
      "STAFF blocked 403 on POST /api/crm/appointments/[id]/whatsapp"
    );
    assert((await servicesGet()).status === 403, "STAFF blocked 403 on GET /api/crm/services");
    assert(
      (await whatsappStatusGet(new NextRequest("http://localhost:3000/api/crm/whatsapp/status"))).status === 403,
      "STAFF blocked 403 on GET /api/crm/whatsapp/status"
    );

    setRole("RECEPTIONIST");
    assert((await servicesGet()).status === 200, "RECEPTIONIST can view services catalog");
    assert(
      (
        await servicesPost(
          new NextRequest("http://localhost:3000/api/crm/services", {
            method: "POST",
            body: JSON.stringify({
              name: "Unauth Service",
              category: "HAIRCUT",
              durationMinutes: 30,
              price: 500,
            }),
          })
        )
      ).status === 403,
      "RECEPTIONIST blocked 403 on POST /api/crm/services"
    );
    assert(
      (await campaignsGet(new NextRequest("http://localhost:3000/api/crm/campaigns"))).status === 403,
      "RECEPTIONIST blocked 403 on GET /api/crm/campaigns"
    );
    assert(
      (await segmentsGet()).status === 403,
      "RECEPTIONIST blocked 403 on GET /api/crm/segments"
    );
    assert(
      (await retentionGet(new NextRequest("http://localhost:3000/api/crm/retention-rules"))).status === 403,
      "RECEPTIONIST blocked 403 on GET /api/crm/retention-rules"
    );

    console.log("  ✓ 4A: All operational & marketing authorization checks match OWNER / RECEPTIONIST / STAFF matrix");

    console.log("\n================================================================================");
    console.log(" ALL MILESTONE 6 PHASE 3 ROLE SECURITY TESTS PASSED (100%)");
    console.log("================================================================================\n");
  } finally {
    (global as any).__TEST_AUTH_USER__ = null;
    await Invoice.deleteOne({ _id: sampleInvoice._id });
    await Customer.deleteOne({ _id: sampleCustomer._id });
    await Service.deleteOne({ _id: sampleService._id });
    await Staff.deleteOne({ _id: sampleStaff._id });
    await User.deleteMany({ _id: { $in: [owner._id, recep._id, staffUser._id] } });
  }
}

runMilestone6Phase3Tests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("\n❌ Test execution failed:", err);
    process.exit(1);
  });
