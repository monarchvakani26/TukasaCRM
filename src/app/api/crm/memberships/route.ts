import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { CustomerMembership } from "@/lib/db/models/CustomerMembership";
import { MembershipPlan } from "@/lib/db/models/MembershipPlan";
import { MembershipRedemption } from "@/lib/db/models/MembershipRedemption";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getFeatureConfig } from "@/config/features";
import {
  MembershipHttpError,
  subscribeCustomerToPlan,
  syncMembershipExpiryStates,
} from "@/lib/memberships/membership-service";
import { z } from "zod";

export const dynamic = "force-dynamic";

const SubscribeSchema = z.object({
  customerId: z.string().min(1),
  planId: z.string().min(1),
  purchaseAmount: z.number().min(0).optional(),
  paymentStatus: z.enum(["PAID", "PENDING", "PARTIAL", "REFUNDED"]).default("PAID"),
  paymentMethod: z.enum(["UPI", "CASH", "CARD", "ONLINE"]).optional(),
  startDate: z.string().optional(),
  notes: z.string().trim().max(500).optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    if (!getFeatureConfig().membershipModuleEnabled) {
      return apiError("Membership module is disabled.", "MODULE_DISABLED", 503);
    }

    await connectToDatabase();
    await syncMembershipExpiryStates();

    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status")?.trim();
    const customerId = searchParams.get("customerId")?.trim();
    const expiringWithinDays = searchParams.get("expiringWithinDays");
    const search = searchParams.get("search")?.trim() || "";
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));
    const skip = (page - 1) * limit;

    const query: Record<string, any> = {};
    if (status && status !== "ALL") query.status = status;
    if (customerId) query.customerId = customerId;

    if (expiringWithinDays) {
      const days = Math.max(1, parseInt(expiringWithinDays, 10) || 14);
      const now = new Date();
      const cutoff = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
      query.status = "ACTIVE";
      query.expiryDate = { $gt: now, $lte: cutoff };
    }

    if (search) {
      const matchingCusts = await Customer.find({
        $or: [
          { name: { $regex: search, $options: "i" } },
          { phone: { $regex: search.replace(/\D/g, "") || search, $options: "i" } },
        ],
      })
        .select("_id")
        .lean();

      query.$or = [
        { membershipNumber: { $regex: search, $options: "i" } },
        { "planSnapshot.name": { $regex: search, $options: "i" } },
        { customerId: { $in: matchingCusts.map((c) => c._id) } },
      ];
    }

    const now = new Date();
    const in14Days = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

    const [memberships, totalCount, activeCount, expiringSoonCount, totalPlansCount, savingsAgg, recentRedemptions] =
      await Promise.all([
        CustomerMembership.find(query)
          .populate({ path: "customerId", model: Customer, select: "name phone email whatsappConsent" })
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        CustomerMembership.countDocuments(query),
        CustomerMembership.countDocuments({ status: "ACTIVE", expiryDate: { $gt: now } }),
        CustomerMembership.countDocuments({ status: "ACTIVE", expiryDate: { $gt: now, $lte: in14Days } }),
        MembershipPlan.countDocuments({ isActive: true }),
        CustomerMembership.aggregate([{ $group: { _id: null, totalSavings: { $sum: "$totalSavings" }, totalRevenue: { $sum: "$purchaseAmount" } } }]),
        MembershipRedemption.find()
          .populate({ path: "customerId", model: Customer, select: "name phone" })
          .populate({ path: "membershipId", model: CustomerMembership, select: "membershipNumber planSnapshot" })
          .sort({ redeemedAt: -1 })
          .limit(20)
          .lean(),
      ]);

    return apiSuccess({
      memberships: memberships.map((m) => {
        const cust = m.customerId as any;
        return {
          id: m._id.toString(),
          membershipNumber: m.membershipNumber,
          customerId: cust?._id?.toString() || m.customerId?.toString(),
          customerName: cust?.name || "Customer",
          customerPhone: cust?.phone || "",
          whatsappConsent: cust?.whatsappConsent || "PENDING",
          planId: m.planId?.toString(),
          planName: m.planSnapshot?.name || "Plan",
          planCode: m.planSnapshot?.code || "",
          discountType: m.planSnapshot?.discountType || "NONE",
          discountValue: m.planSnapshot?.discountValue || 0,
          eligibilityMode: m.planSnapshot?.eligibilityMode || "ALL",
          purchaseAmount: m.purchaseAmount,
          paymentStatus: m.paymentStatus,
          paymentMethod: m.paymentMethod || null,
          startDate: new Date(m.startDate).toISOString(),
          expiryDate: new Date(m.expiryDate).toISOString(),
          status: m.status,
          totalSavings: m.totalSavings || 0,
          redemptionCount: m.redemptionCount || 0,
          createdAt: m.createdAt.toISOString(),
        };
      }),
      metrics: {
        activeCount,
        expiringSoonCount,
        activePlansCount: totalPlansCount,
        totalSavingsRedeemed: Math.round((savingsAgg[0]?.totalSavings || 0) * 100) / 100,
        totalSubscriptionRevenue: Math.round((savingsAgg[0]?.totalRevenue || 0) * 100) / 100,
      },
      recentRedemptions: recentRedemptions.map((r) => {
        const cust = r.customerId as any;
        const mem = r.membershipId as any;
        return {
          id: r._id.toString(),
          membershipNumber: mem?.membershipNumber || "",
          planName: mem?.planSnapshot?.name || "",
          customerName: cust?.name || "Customer",
          customerPhone: cust?.phone || "",
          benefitType: r.benefitType,
          discountAmount: r.discountAmount,
          eligibleSubtotal: r.eligibleSubtotal,
          billingTransactionId: r.billingTransactionId,
          redeemedByName: r.redeemedByName || r.redeemedBy,
          redeemedAt: new Date(r.redeemedAt).toISOString(),
        };
      }),
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit) || 1,
      },
    });
  } catch (error: any) {
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to access memberships", "FORBIDDEN", 403);
    }
    return apiError("Failed to fetch memberships", "SERVER_ERROR", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    if (!getFeatureConfig().membershipModuleEnabled) {
      return apiError("Membership module is disabled.", "MODULE_DISABLED", 503);
    }

    const body = await req.json().catch(() => null);
    const parsed = SubscribeSchema.safeParse(body);
    if (!parsed.success) {
      return apiError("Invalid membership subscription data", "VALIDATION_ERROR", 400, parsed.error.format());
    }

    const d = parsed.data;
    const membership = await subscribeCustomerToPlan({
      customerId: d.customerId,
      planId: d.planId,
      purchaseAmount: d.purchaseAmount,
      paymentStatus: d.paymentStatus,
      paymentMethod: d.paymentMethod,
      startDate: d.startDate ? new Date(d.startDate) : undefined,
      notes: d.notes,
      actorId: (user as any).id || (user as any).userId || "STAFF",
      actorName: user.name || user.email,
    });

    return apiSuccess(
      {
        membership: {
          id: membership._id.toString(),
          membershipNumber: membership.membershipNumber,
          customerId: membership.customerId.toString(),
          planName: membership.planSnapshot?.name,
          startDate: membership.startDate.toISOString(),
          expiryDate: membership.expiryDate.toISOString(),
          status: membership.status,
          purchaseAmount: membership.purchaseAmount,
          paymentStatus: membership.paymentStatus,
        },
        message: `Membership ${membership.membershipNumber} activated successfully.`,
      },
      201
    );
  } catch (error: any) {
    if (error instanceof MembershipHttpError) {
      return apiError(error.message, error.code, error.status, error.details);
    }
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to create membership subscriptions", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to subscribe customer", "BAD_REQUEST", 400);
  }
}
