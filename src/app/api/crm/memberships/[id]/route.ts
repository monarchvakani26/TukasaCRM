import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { CustomerMembership } from "@/lib/db/models/CustomerMembership";
import { MembershipRedemption } from "@/lib/db/models/MembershipRedemption";
import { MembershipOtp } from "@/lib/db/models/MembershipOtp";
import { Invoice } from "@/lib/db/models/Invoice";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { syncMembershipExpiryStates } from "@/lib/memberships/membership-service";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();
    await syncMembershipExpiryStates();

    const membership = await CustomerMembership.findById(params.id)
      .populate({ path: "customerId", model: Customer, select: "name phone email status whatsappConsent" })
      .lean();

    if (!membership) {
      return apiError("Membership not found.", "NOT_FOUND", 404);
    }

    const [redemptions, otps] = await Promise.all([
      MembershipRedemption.find({ membershipId: membership._id })
        .populate({ path: "invoiceId", model: Invoice, select: "invoiceNumber total" })
        .sort({ redeemedAt: -1 })
        .lean(),
      MembershipOtp.find({ membershipId: membership._id })
        .select("-otpHash")
        .sort({ createdAt: -1 })
        .limit(20)
        .lean(),
    ]);

    return apiSuccess({
      membership: {
        id: membership._id.toString(),
        membershipNumber: membership.membershipNumber,
        customer: membership.customerId,
        planId: membership.planId?.toString(),
        planSnapshot: membership.planSnapshot,
        purchaseAmount: membership.purchaseAmount,
        paymentStatus: membership.paymentStatus,
        paymentMethod: membership.paymentMethod || null,
        startDate: new Date(membership.startDate).toISOString(),
        expiryDate: new Date(membership.expiryDate).toISOString(),
        status: membership.status,
        freeServiceUsage: membership.freeServiceUsage || [],
        monthlyBenefitUsage: membership.monthlyBenefitUsage || [],
        totalSavings: membership.totalSavings || 0,
        redemptionCount: membership.redemptionCount || 0,
        renewalHistory: membership.renewalHistory || [],
        statusHistory: membership.statusHistory || [],
        createdAt: membership.createdAt.toISOString(),
      },
      redemptions: redemptions.map((r) => ({
        id: r._id.toString(),
        invoiceNumber: (r.invoiceId as any)?.invoiceNumber || null,
        billingTransactionId: r.billingTransactionId,
        benefitType: r.benefitType,
        eligibleSubtotal: r.eligibleSubtotal,
        discountAmount: r.discountAmount,
        freeServicesApplied: r.freeServicesApplied || [],
        monthlyBenefitApplied: r.monthlyBenefitApplied || null,
        redeemedByName: r.redeemedByName || r.redeemedBy,
        redeemedAt: new Date(r.redeemedAt).toISOString(),
      })),
      otpAudit: otps.map((o) => ({
        id: o._id.toString(),
        billingTransactionId: o.billingTransactionId,
        status: o.status,
        attempts: o.attempts,
        deliveryMode: o.deliveryMode,
        expiresAt: new Date(o.expiresAt).toISOString(),
        verifiedAt: o.verifiedAt ? new Date(o.verifiedAt).toISOString() : null,
        consumedAt: o.consumedAt ? new Date(o.consumedAt).toISOString() : null,
        createdAt: o.createdAt.toISOString(),
        auditLog: o.auditLog || [],
      })),
    });
  } catch (error: any) {
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized", "FORBIDDEN", 403);
    }
    return apiError("Failed to fetch membership profile", "SERVER_ERROR", 500);
  }
}
