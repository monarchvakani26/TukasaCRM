import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { Appointment } from "@/lib/db/models/Appointment";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { Invoice } from "@/lib/db/models/Invoice";
import { CustomerMembership } from "@/lib/db/models/CustomerMembership";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { normalizePhone } from "@/lib/utils";
import { resolveAppointmentSummary } from "@/lib/appointments/helpers";
import { z } from "zod";

export const dynamic = "force-dynamic";

const UpdateCustomerSchema = z.object({
  name: z.string().min(2).max(100).optional(),
  phone: z.string().min(10).optional(),
  email: z.string().email().optional().or(z.literal("")),
  gender: z
    .enum(["FEMALE", "MALE", "OTHER", "PREFER_NOT_TO_SAY"])
    .optional(),
  address: z.string().max(300).optional(),
  notes: z.string().max(2000).optional(),
  tags: z.array(z.string()).optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "VIP", "BLOCKED"]).optional(),
  whatsappConsent: z.enum(["CONSENTED", "OPTED_OUT", "PENDING"]).optional(),
});

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST", "STAFF"]);
    await connectToDatabase();

    const customerId = params?.id;
    if (!customerId) {
      return apiError("Customer ID is required", "BAD_REQUEST", 400);
    }

    const customer = await Customer.findById(customerId).lean();
    if (!customer) {
      return apiError("Customer not found", "NOT_FOUND", 404);
    }

    // Parallel fetch of Appointment History, Invoice History, and Memberships
    const [appointments, invoices, memberships] = await Promise.all([
      Appointment.find({ customerId: customer._id })
        .populate({ path: "serviceId", model: Service, select: "name price durationMinutes category" })
        .populate({ path: "staffId", model: Staff, select: "name colorCode role" })
        .sort({ date: -1, startTime: -1 })
        .lean(),
      Invoice.find({ customerId: customer._id })
        .sort({ createdAt: -1 })
        .lean(),
      CustomerMembership.find({ customerId: customer._id })
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    const formattedAppointments = appointments.map((apt) => {
      const staff = apt.staffId as any;
      const summary = resolveAppointmentSummary(apt);

      return {
        id: apt._id.toString(),
        reference: apt.bookingReference,
        serviceName: summary.serviceName,
        serviceCategory: summary.serviceCategory,
        staffName: staff?.name || "Unassigned",
        date: apt.date,
        time: apt.startTime,
        endTime: apt.endTime,
        price: summary.totalAmount,
        status: apt.status,
        source: apt.source,
        notes: apt.notes || "",
        createdAt: apt.createdAt.toISOString(),
      };
    });

    const formattedInvoices = invoices.map((inv) => ({
      id: inv._id.toString(),
      invoiceNumber: inv.invoiceNumber,
      total: inv.total,
      paidAmount: inv.paidAmount ?? (inv.paymentStatus === "PAID" ? inv.total : 0),
      balanceAmount: inv.balanceAmount ?? 0,
      paymentStatus: inv.paymentStatus,
      paymentMethod: inv.paymentMethod || "UNSPECIFIED",
      itemsCount: inv.items?.length || 0,
      paidAt: inv.paidAt ? inv.paidAt.toISOString() : null,
      createdAt: inv.createdAt.toISOString(),
    }));

    return apiSuccess({
      customer: {
        id: customer._id.toString(),
        name: customer.name,
        phone: customer.phone,
        email: customer.email || "",
        gender: customer.gender || "PREFER_NOT_TO_SAY",
        address: customer.address || "",
        notes: customer.notes || "",
        tags: customer.tags || [],
        status: customer.status || "ACTIVE",
        whatsappConsent: customer.whatsappConsent || "PENDING",
        whatsappConsentUpdatedAt: customer.whatsappConsentUpdatedAt
          ? customer.whatsappConsentUpdatedAt.toISOString()
          : null,
        whatsappConsentSource: customer.whatsappConsentSource || "CRM_MANUAL",
        consentEvidence: customer.consentEvidence || null,
        consentAuditLog: (customer.consentAuditLog || []).map((entry: any) => ({
          previousStatus: entry.previousStatus,
          newStatus: entry.newStatus,
          source: entry.source,
          evidenceType: entry.evidenceType,
          referenceId: entry.referenceId,
          notes: entry.notes,
          verifiedVerbalDetails: entry.verifiedVerbalDetails,
          performedBy: entry.performedBy,
          performedByName: entry.performedByName,
          timestamp: entry.timestamp ? new Date(entry.timestamp).toISOString() : null,
        })),
        totalVisits: customer.totalVisits || 0,
        totalSpend: customer.totalSpend || 0,
        lastVisitAt: customer.lastVisitAt ? customer.lastVisitAt.toISOString() : null,
        createdAt: customer.createdAt.toISOString(),
        updatedAt: customer.updatedAt.toISOString(),
      },
      appointments: formattedAppointments,
      invoices: formattedInvoices,
      memberships: memberships.map((m) => ({
        id: m._id.toString(),
        membershipNumber: m.membershipNumber,
        planName: m.planSnapshot?.name || "Membership",
        status: m.status,
        startDate: new Date(m.startDate).toISOString(),
        expiryDate: new Date(m.expiryDate).toISOString(),
        totalSavings: m.totalSavings || 0,
        redemptionCount: m.redemptionCount || 0,
      })),
    });
  } catch (error: any) {
    console.error("Get customer profile error:", error);
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Authentication required", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to fetch customer profile", "SERVER_ERROR", 500);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const customerId = params?.id;
    const body = await req.json().catch(() => null);
    const parsed = UpdateCustomerSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "Invalid customer update data",
        "VALIDATION_ERROR",
        400,
        parsed.error.format()
      );
    }

    const customer = await Customer.findById(customerId);
    if (!customer) {
      return apiError("Customer not found", "NOT_FOUND", 404);
    }

    const data = parsed.data;

    // If phone number is being changed, normalize and verify uniqueness
    if (data.phone) {
      const normalized = normalizePhone(data.phone);
      if (normalized.length !== 10) {
        return apiError("Phone must be a valid 10-digit mobile number", "INVALID_PHONE", 400);
      }

      if (normalized !== customer.phone) {
        const existing = await Customer.findOne({
          phone: normalized,
          _id: { $ne: customer._id },
        });

        if (existing) {
          return apiError(
            `Another customer already has mobile number +91 ${normalized} (${existing.name}).`,
            "DUPLICATE_PHONE_NUMBER",
            409
          );
        }
        customer.phone = normalized;
      }
    }

    if (
      data.whatsappConsent !== undefined &&
      data.whatsappConsent !== customer.whatsappConsent
    ) {
      return apiError(
        "WhatsApp consent status can only be changed by the Salon Owner via Consent Management with documented evidence.",
        "CONSENT_ENDPOINT_REQUIRED",
        403
      );
    }

    if (data.name !== undefined) customer.name = data.name.trim();
    if (data.email !== undefined) customer.email = data.email.trim() || undefined;
    if (data.gender !== undefined) customer.gender = data.gender;
    if (data.address !== undefined) customer.address = data.address.trim() || undefined;
    if (data.notes !== undefined) customer.notes = data.notes.trim() || undefined;
    if (data.tags !== undefined) customer.tags = data.tags;
    if (data.status !== undefined) customer.status = data.status;

    await customer.save();

    return apiSuccess({
      id: customer._id.toString(),
      name: customer.name,
      phone: customer.phone,
      status: customer.status,
      whatsappConsent: customer.whatsappConsent,
      notes: customer.notes,
      message: "Customer profile updated successfully",
    });
  } catch (error: any) {
    console.error("Update customer error:", error);
    if (error.code === 11000) {
      return apiError("Duplicate phone number conflict", "DUPLICATE_PHONE_NUMBER", 409);
    }
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to update customer", "FORBIDDEN", 403);
    }
    return apiError("Failed to update customer", "SERVER_ERROR", 500);
  }
}

