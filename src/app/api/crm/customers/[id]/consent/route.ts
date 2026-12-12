import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { upsertCustomerConsentRecord } from "@/lib/db/models/CustomerConsent";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { z } from "zod";

const ConsentUpdateSchema = z.object({
  channel: z.enum(["WHATSAPP", "EMAIL"]).optional().default("WHATSAPP"),
  status: z.enum(["CONSENTED", "OPTED_OUT", "PENDING", "UNKNOWN"]),
  evidenceType: z
    .enum(["WRITTEN_FORM", "DIGITAL_CHECKBOX", "INBOUND_KEYWORD", "VERIFIED_VERBAL"])
    .optional(),
  referenceId: z.string().trim().max(100).optional(),
  notes: z.string().trim().max(500).optional(),
  verifiedVerbalDetails: z
    .object({
      verifiedBy: z.string().trim().min(1, "VerifiedBy attribution is required"),
      context: z.string().trim().min(1, "Operational context is required").max(300),
      verifiedAt: z.coerce.date().optional(),
    })
    .optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    // Strictly OWNER only — receptionists or staff cannot grant marketing consent
    const authUser = await requireAuthUser(["OWNER"]);
    const actorId = (authUser as any).id || (authUser as any).userId || "OWNER";
    const actorName = (authUser as any).name || (authUser as any).email || "Salon Owner";
    await connectToDatabase();

    const customerId = params.id;
    const customer = await Customer.findById(customerId);

    if (!customer) {
      return apiError("Customer not found", "NOT_FOUND", 404);
    }

    const body = await req.json().catch(() => null);
    const parsed = ConsentUpdateSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "Invalid consent data provided",
        "VALIDATION_ERROR",
        400,
        parsed.error.format()
      );
    }

    const { channel, status, evidenceType, referenceId, notes, verifiedVerbalDetails } = parsed.data;
    const now = new Date();

    if (channel === "EMAIL") {
      const prevEmail = customer.emailConsent || "UNKNOWN";
      const nextEmailStatus = status === "PENDING" ? "UNKNOWN" : status;
      if (prevEmail === "OPTED_OUT" && nextEmailStatus === "UNKNOWN") {
        return apiError(
          "Cannot reset an OPTED_OUT email consent back to UNKNOWN.",
          "OPTED_OUT_PROTECTION",
          400
        );
      }
      if (nextEmailStatus === "CONSENTED" && (!evidenceType || !referenceId?.trim())) {
        return apiError(
          "evidenceType and referenceId are mandatory when granting CONSENTED email status",
          "MISSING_EVIDENCE_TYPE",
          400
        );
      }
      customer.emailConsent = nextEmailStatus;
      customer.emailConsentSource = "CRM_MANUAL";
      customer.emailConsentUpdatedAt = now;
      await customer.save();
      await upsertCustomerConsentRecord({
        customerId: customer._id,
        phone: customer.phone,
        email: customer.email,
        emailStatus: nextEmailStatus,
        emailSource: "CRM_MANUAL",
        evidenceType,
        referenceId: referenceId?.trim(),
        notes: notes?.trim(),
        updatedBy: actorId,
      });
      return apiSuccess({
        customerId: customer._id.toString(),
        channel: "EMAIL",
        emailConsent: customer.emailConsent,
        message: `Email consent status successfully updated to ${customer.emailConsent}`,
      });
    }

    const mappedWaStatus = status === "UNKNOWN" ? "PENDING" : status;
    const previousStatus = customer.whatsappConsent || "PENDING";

    // Protect OPTED_OUT customers from being silently reset back to PENDING
    if (previousStatus === "OPTED_OUT" && mappedWaStatus === "PENDING") {
      return apiError(
        "Cannot reset an OPTED_OUT customer back to PENDING. Explicit opt-in evidence is required to re-subscribe.",
        "OPTED_OUT_PROTECTION",
        400
      );
    }

    // 1. If transitioning to CONSENTED: Evidence and ReferenceId are strictly mandatory
    if (mappedWaStatus === "CONSENTED") {
      if (!evidenceType) {
        return apiError(
          "evidenceType is mandatory when granting CONSENTED status ('WRITTEN_FORM', 'DIGITAL_CHECKBOX', 'INBOUND_KEYWORD', 'VERIFIED_VERBAL')",
          "MISSING_EVIDENCE_TYPE",
          400
        );
      }

      if (!referenceId || referenceId.trim().length === 0) {
        return apiError(
          "referenceId (form number, receipt reference, or inbound message ID) is mandatory when granting CONSENTED status",
          "MISSING_REFERENCE_ID",
          400
        );
      }

      if (evidenceType === "VERIFIED_VERBAL") {
        if (!verifiedVerbalDetails?.verifiedBy || !verifiedVerbalDetails?.context) {
          return apiError(
            "VERIFIED_VERBAL consent requires verifiedBy attribution and affirmative operational context",
            "MISSING_VERBAL_DETAILS",
            400
          );
        }
      }

      const formattedVerbal =
        evidenceType === "VERIFIED_VERBAL" && verifiedVerbalDetails
          ? {
              verifiedBy: verifiedVerbalDetails.verifiedBy.trim(),
              verifiedAt: verifiedVerbalDetails.verifiedAt || now,
              context: verifiedVerbalDetails.context.trim(),
            }
          : undefined;

      customer.whatsappConsent = "CONSENTED";
      customer.whatsappConsentSource = "CRM_MANUAL";
      customer.whatsappConsentUpdatedAt = now;
      customer.consentEvidence = {
        evidenceType,
        referenceId: referenceId.trim(),
        notes: notes ? notes.trim() : undefined,
        recordedBy: actorId,
        verifiedVerbalDetails: formattedVerbal,
        recordedAt: now,
      };

      customer.consentAuditLog = customer.consentAuditLog || [];
      customer.consentAuditLog.push({
        previousStatus,
        newStatus: "CONSENTED",
        source: "CRM_MANUAL",
        evidenceType,
        referenceId: referenceId.trim(),
        notes: notes ? notes.trim() : undefined,
        verifiedVerbalDetails: formattedVerbal,
        performedBy: actorId,
        performedByName: actorName,
        timestamp: now,
      });
    } else if (mappedWaStatus === "OPTED_OUT") {
      // Opting out: Record timestamp and source, preserve audit log
      customer.whatsappConsent = "OPTED_OUT";
      customer.whatsappConsentSource = "CRM_MANUAL";
      customer.whatsappConsentUpdatedAt = now;
      if (notes) {
        customer.notes = customer.notes
          ? `${customer.notes}\n[Consent Opt-Out by Owner on ${now.toISOString()}]: ${notes}`
          : `[Consent Opt-Out by Owner on ${now.toISOString()}]: ${notes}`;
      }

      customer.consentAuditLog = customer.consentAuditLog || [];
      customer.consentAuditLog.push({
        previousStatus,
        newStatus: "OPTED_OUT",
        source: "CRM_MANUAL",
        notes: notes ? notes.trim() : undefined,
        performedBy: actorId,
        performedByName: actorName,
        timestamp: now,
      });
    } else if (mappedWaStatus === "PENDING") {
      // Resetting to PENDING (only permitted if not OPTED_OUT)
      customer.whatsappConsent = "PENDING";
      customer.whatsappConsentSource = "CRM_MANUAL";
      customer.whatsappConsentUpdatedAt = now;
      customer.consentEvidence = undefined;

      customer.consentAuditLog = customer.consentAuditLog || [];
      customer.consentAuditLog.push({
        previousStatus,
        newStatus: "PENDING",
        source: "CRM_MANUAL",
        notes: notes ? notes.trim() : "Reset to PENDING by Owner",
        performedBy: actorId,
        performedByName: actorName,
        timestamp: now,
      });
    }

    await customer.save();
    await upsertCustomerConsentRecord({
      customerId: customer._id,
      phone: customer.phone,
      email: customer.email,
      whatsappStatus: customer.whatsappConsent,
      whatsappSource: customer.whatsappConsentSource || "CRM_MANUAL",
      evidenceType: customer.consentEvidence?.evidenceType,
      referenceId: customer.consentEvidence?.referenceId,
      notes: notes?.trim(),
      updatedBy: actorId,
    });

    return apiSuccess({
      customerId: customer._id.toString(),
      name: customer.name,
      phone: customer.phone,
      whatsappConsent: customer.whatsappConsent,
      emailConsent: customer.emailConsent || "UNKNOWN",
      whatsappConsentUpdatedAt: customer.whatsappConsentUpdatedAt,
      whatsappConsentSource: customer.whatsappConsentSource,
      consentEvidence: customer.consentEvidence,
      consentAuditLog: customer.consentAuditLog,
      message: `WhatsApp consent status successfully updated to ${customer.whatsappConsent}`,
    });
  } catch (error: any) {
    console.error("Customer consent update error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can update marketing consent status", "FORBIDDEN", 403);
    }
    return apiError("Failed to update customer consent status", "SERVER_ERROR", 500);
  }
}

