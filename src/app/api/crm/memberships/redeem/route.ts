import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getFeatureConfig } from "@/config/features";
import { MembershipHttpError } from "@/lib/memberships/membership-service";
import { consumeOtpAndRedeemMembership } from "@/lib/memberships/otp-service";
import { z } from "zod";

export const dynamic = "force-dynamic";

const RedeemSchema = z.object({
  otpId: z.string().min(1),
  customerId: z.string().min(1),
  membershipId: z.string().min(1),
  billingTransactionId: z.string().trim().min(4).max(120),
  invoiceId: z.string().optional(),
  items: z
    .array(
      z.object({
        serviceId: z.string().optional(),
        description: z.string().min(1),
        quantity: z.number().min(1).default(1),
        unitPrice: z.number().min(0),
      })
    )
    .min(1),
  applyFreeServices: z.boolean().optional().default(true),
  selectedMonthlyBenefitCode: z.string().optional(),
  notes: z.string().trim().max(500).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    if (!getFeatureConfig().membershipModuleEnabled) {
      return apiError("Membership module is disabled.", "MODULE_DISABLED", 503);
    }

    const body = await req.json().catch(() => null);
    const parsed = RedeemSchema.safeParse(body);
    if (!parsed.success) {
      return apiError("Invalid redemption request", "VALIDATION_ERROR", 400, parsed.error.format());
    }

    const { redemption, benefit } = await consumeOtpAndRedeemMembership({
      ...parsed.data,
      actorId: (user as any).id || (user as any).userId || "STAFF",
      actorName: user.name || user.email,
    });

    return apiSuccess(
      {
        redemption: {
          id: redemption._id.toString(),
          membershipId: redemption.membershipId.toString(),
          billingTransactionId: redemption.billingTransactionId,
          benefitType: redemption.benefitType,
          discountAmount: redemption.discountAmount,
          eligibleSubtotal: redemption.eligibleSubtotal,
          freeServicesApplied: redemption.freeServicesApplied,
          monthlyBenefitApplied: redemption.monthlyBenefitApplied || null,
          redeemedAt: redemption.redeemedAt.toISOString(),
        },
        benefit,
        message: `Membership discount of ₹${redemption.discountAmount} redeemed successfully.`,
      },
      201
    );
  } catch (error: any) {
    if (error instanceof MembershipHttpError) {
      return apiError(error.message, error.code, error.status, error.details);
    }
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to redeem membership benefit", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to redeem membership benefit", "BAD_REQUEST", 400);
  }
}
