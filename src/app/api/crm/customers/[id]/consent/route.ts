import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { z } from "zod";

const ConsentUpdateSchema = z.object({
  status: z.enum(["CONSENTED", "OPTED_OUT", "PENDING"]),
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

    const { status, evidenceType, referenceId, notes, verifiedVerbalDetails } = parsed.data;

    // 1. If transitioning to CONSENTED: Evidence and ReferenceId are strictly mandatory
    if (status === "CONSENTED") {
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

      customer.whatsappConsent = "CONSENTED";
      customer.whatsappConsentSource = "CRM_MANUAL";
      customer.whatsappConsentUpdatedAt = new Date();
      customer.consentEvidence = {
        evidenceType,
        referenceId: referenceId.trim(),
        notes: notes ? notes.trim() : undefined,
        recordedBy: authUser.userId,
        verifiedVerbalDetails:
          evidenceType === "VERIFIED_VERBAL" && verifiedVerbalDetails
            ? {
                verifiedBy: verifiedVerbalDetails.verifiedBy.trim(),
                verifiedAt: verifiedVerbalDetails.verifiedAt || new Date(),
                context: verifiedVerbalDetails.context.trim(),
              }
            : undefined,
        recordedAt: new Date(),
      };
    } else if (status === "OPTED_OUT") {
      // Opting out: Record timestamp and source, clear marketing cooldown
      customer.whatsappConsent = "OPTED_OUT";
      customer.whatsappConsentSource = "CRM_MANUAL";
      customer.whatsappConsentUpdatedAt = new Date();
      if (notes) {
        customer.notes = customer.notes
          ? `${customer.notes}\n[Consent Opt-Out by Owner on ${new Date().toISOString()}]: ${notes}`
          : `[Consent Opt-Out by Owner on ${new Date().toISOString()}]: ${notes}`;
      }
    } else if (status === "PENDING") {
      // Resetting to PENDING
      customer.whatsappConsent = "PENDING";
      customer.whatsappConsentSource = "CRM_MANUAL";
      customer.whatsappConsentUpdatedAt = new Date();
      customer.consentEvidence = undefined;
    }

    await customer.save();

    return apiSuccess({
      customerId: customer._id.toString(),
      name: customer.name,
      phone: customer.phone,
      whatsappConsent: customer.whatsappConsent,
      whatsappConsentUpdatedAt: customer.whatsappConsentUpdatedAt,
      whatsappConsentSource: customer.whatsappConsentSource,
      consentEvidence: customer.consentEvidence,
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

