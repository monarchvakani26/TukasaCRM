import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { getNextMembershipNumber } from "@/lib/db/models/Counter";
import {
  MembershipPlan,
  IMembershipPlanDocument,
  MembershipDiscountType,
  MembershipEligibilityMode,
} from "@/lib/db/models/MembershipPlan";
import {
  CustomerMembership,
  ICustomerMembershipDocument,
  MembershipPaymentStatus,
  MembershipSubscriptionStatus,
} from "@/lib/db/models/CustomerMembership";
import { RedemptionBenefitType } from "@/lib/db/models/MembershipRedemption";
import { toPaise, toRupees } from "@/lib/money";

export class MembershipHttpError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
    public readonly details?: Record<string, any>
  ) {
    super(message);
  }
}

export function getCurrentKolkataYearMonth(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
  }).format(now); // "YYYY-MM"
}

/**
 * Transitions any expired ACTIVE memberships to EXPIRED automatically.
 */
export async function syncMembershipExpiryStates(now = new Date()): Promise<number> {
  await connectToDatabase();
  const expired = await CustomerMembership.find({
    status: "ACTIVE",
    expiryDate: { $lte: now },
  });

  for (const m of expired) {
    m.status = "EXPIRED";
    m.statusHistory.push({
      action: "EXPIRED",
      previousStatus: "ACTIVE",
      newStatus: "EXPIRED",
      performedBy: "SYSTEM",
      performedByName: "Expiry Evaluator",
      notes: "Validity period elapsed.",
      timestamp: now,
    });
    await m.save();
  }

  return expired.length;
}

export interface CalculateMembershipBenefitLineItem {
  serviceId?: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface CalculateMembershipBenefitInput {
  membershipId: string;
  customerId: string;
  items: CalculateMembershipBenefitLineItem[];
  applyFreeServices?: boolean;
  selectedMonthlyBenefitCode?: string;
  now?: Date;
}

export interface CalculatedMembershipBenefitResult {
  eligible: boolean;
  reason?: string;
  membershipNumber: string;
  planName: string;
  eligibleSubtotal: number;
  discountAmount: number;
  freeServicesApplied: Array<{
    serviceId: string;
    serviceName: string;
    quantity: number;
    valueSaved: number;
  }>;
  monthlyBenefitApplied?: {
    benefitCode: string;
    title: string;
    valueSaved: number;
  };
  benefitType: RedemptionBenefitType;
  serviceIds: string[];
  remainingFreeServices: Array<{
    serviceId: string;
    serviceName: string;
    period: "TOTAL" | "MONTHLY";
    remaining: number;
  }>;
}

export async function calculateServerMembershipBenefit(
  input: CalculateMembershipBenefitInput
): Promise<CalculatedMembershipBenefitResult> {
  const now = input.now ?? new Date();
  await connectToDatabase();
  await syncMembershipExpiryStates(now);

  const membership = await CustomerMembership.findById(input.membershipId).lean();
  if (!membership) {
    throw new MembershipHttpError("Membership subscription not found.", "MEMBERSHIP_NOT_FOUND", 404);
  }

  if (membership.customerId.toString() !== input.customerId.toString()) {
    throw new MembershipHttpError(
      "Membership does not belong to the specified customer.",
      "MEMBERSHIP_CUSTOMER_MISMATCH",
      403
    );
  }

  const baseResp = {
    membershipNumber: membership.membershipNumber,
    planName: membership.planSnapshot?.name || "Membership Plan",
    eligibleSubtotal: 0,
    discountAmount: 0,
    freeServicesApplied: [] as CalculatedMembershipBenefitResult["freeServicesApplied"],
    benefitType: "PERCENTAGE_DISCOUNT" as RedemptionBenefitType,
    serviceIds: [] as string[],
    remainingFreeServices: [] as CalculatedMembershipBenefitResult["remainingFreeServices"],
  };

  if (membership.status !== "ACTIVE") {
    return {
      ...baseResp,
      eligible: false,
      reason: `Membership is ${membership.status}.`,
    };
  }

  if (now < new Date(membership.startDate) || now >= new Date(membership.expiryDate)) {
    return {
      ...baseResp,
      eligible: false,
      reason: "Membership is outside its validity window.",
    };
  }

  if (membership.paymentStatus === "REFUNDED" || membership.paymentStatus === "PENDING") {
    return {
      ...baseResp,
      eligible: false,
      reason: `Membership payment status (${membership.paymentStatus}) does not allow redemption.`,
    };
  }

  const snap = membership.planSnapshot;
  const eligibleIds = new Set((snap.eligibleServiceIds || []).map((id: any) => id.toString()));
  const excludedIds = new Set((snap.excludedServiceIds || []).map((id: any) => id.toString()));
  const yearMonth = getCurrentKolkataYearMonth(now);

  // Remaining free service quotas
  const remainingQuotaMap = new Map<
    string,
    { serviceName: string; period: "TOTAL" | "MONTHLY"; remaining: number }
  >();
  for (const fs of snap.freeServices || []) {
    const sid = fs.serviceId.toString();
    const usageDoc = (membership.freeServiceUsage || []).find(
      (u: any) => u.serviceId.toString() === sid
    );
    const used =
      fs.period === "MONTHLY"
        ? (usageDoc?.monthlyUsed?.[yearMonth] || 0)
        : (usageDoc?.totalUsed || 0);
    const remaining = Math.max(0, fs.quantity - used);
    remainingQuotaMap.set(sid, {
      serviceName: fs.serviceName,
      period: fs.period,
      remaining,
    });
  }

  const remainingFreeServices = Array.from(remainingQuotaMap.entries()).map(([serviceId, info]) => ({
    serviceId,
    serviceName: info.serviceName,
    period: info.period,
    remaining: info.remaining,
  }));

  // Determine service eligibility across invoice items
  const serviceIdsSet = new Set<string>();
  let eligibleSubtotalPaise = 0;
  let freeServiceDiscountPaise = 0;
  const freeServicesApplied: CalculatedMembershipBenefitResult["freeServicesApplied"] = [];

  for (const line of input.items || []) {
    const qty = Math.max(1, Math.floor(line.quantity || 1));
    const unitPaise = Math.max(0, toPaise(line.unitPrice || 0));
    const lineTotalPaise = qty * unitPaise;
    const sid = line.serviceId?.trim();

    if (sid) serviceIdsSet.add(sid);

    let isLineEligible = true;
    if (snap.eligibilityMode === "INCLUDE") {
      isLineEligible = Boolean(sid && eligibleIds.has(sid));
    } else if (snap.eligibilityMode === "EXCLUDE") {
      isLineEligible = !sid || !excludedIds.has(sid);
    }

    if (!isLineEligible) continue;

    // Free service allowance takes priority on matching serviceId if requested (default true)
    let consumedFreeQty = 0;
    if (input.applyFreeServices !== false && sid && remainingQuotaMap.has(sid)) {
      const quota = remainingQuotaMap.get(sid)!;
      if (quota.remaining > 0) {
        consumedFreeQty = Math.min(qty, quota.remaining);
        quota.remaining -= consumedFreeQty;
        const savedPaise = consumedFreeQty * unitPaise;
        freeServiceDiscountPaise += savedPaise;
        freeServicesApplied.push({
          serviceId: sid,
          serviceName: quota.serviceName || line.description,
          quantity: consumedFreeQty,
          valueSaved: toRupees(savedPaise),
        });
      }
    }

    const chargeableQty = qty - consumedFreeQty;
    eligibleSubtotalPaise += lineTotalPaise;
    // Note: percentage/flat discount applies only on remainder after free-service items
    void chargeableQty;
  }

  const remainingChargeablePaise = Math.max(0, eligibleSubtotalPaise - freeServiceDiscountPaise);

  if (eligibleSubtotalPaise === 0) {
    return {
      ...baseResp,
      eligible: false,
      reason: "None of the billed services are eligible under this membership plan.",
      remainingFreeServices,
    };
  }

  // Monthly benefit calculation if selected
  let monthlyBenefitPaise = 0;
  let monthlyBenefitApplied: CalculatedMembershipBenefitResult["monthlyBenefitApplied"];
  if (input.selectedMonthlyBenefitCode) {
    const code = input.selectedMonthlyBenefitCode.trim().toUpperCase();
    const benefitDef = (snap.monthlyBenefits || []).find((b: any) => b.code === code);
    if (!benefitDef) {
      return {
        ...baseResp,
        eligible: false,
        reason: `Monthly benefit '${code}' is not included in this membership plan.`,
        remainingFreeServices,
      };
    }

    const usageDoc = (membership.monthlyBenefitUsage || []).find((u: any) => u.benefitCode === code);
    const usedThisMonth = usageDoc?.monthlyUsed?.[yearMonth] || 0;
    if (usedThisMonth >= benefitDef.monthlyLimit) {
      return {
        ...baseResp,
        eligible: false,
        reason: `Monthly benefit '${benefitDef.title}' limit (${benefitDef.monthlyLimit}/month) reached for ${yearMonth}.`,
        remainingFreeServices,
      };
    }

    const baseForBenefitPaise = Math.max(0, remainingChargeablePaise);
    if (benefitDef.discountType === "FREE") {
      // If linked to a specific service, waive one unit of that service; else waive up to benefitDef.discountValue || base
      if (benefitDef.serviceId) {
        const matchedLine = input.items.find(
          (it) => it.serviceId?.trim() === benefitDef.serviceId?.toString()
        );
        if (!matchedLine) {
          return {
            ...baseResp,
            eligible: false,
            reason: `Monthly benefit '${benefitDef.title}' requires its designated service on the bill.`,
            remainingFreeServices,
          };
        }
        monthlyBenefitPaise = Math.min(baseForBenefitPaise, toPaise(matchedLine.unitPrice || 0));
      } else {
        monthlyBenefitPaise = Math.min(baseForBenefitPaise, toPaise(benefitDef.discountValue || 0) || baseForBenefitPaise);
      }
    } else if (benefitDef.discountType === "PERCENTAGE") {
      monthlyBenefitPaise = Math.round((baseForBenefitPaise * Math.min(100, benefitDef.discountValue || 0)) / 100);
    } else {
      monthlyBenefitPaise = Math.min(baseForBenefitPaise, toPaise(benefitDef.discountValue || 0));
    }

    if (monthlyBenefitPaise > 0) {
      monthlyBenefitApplied = {
        benefitCode: code,
        title: benefitDef.title,
        valueSaved: toRupees(monthlyBenefitPaise),
      };
    }
  }

  // Standard percentage or flat membership discount on remaining eligible subtotal
  const postBenefitPaise = Math.max(0, remainingChargeablePaise - monthlyBenefitPaise);
  let planDiscountPaise = 0;

  if (postBenefitPaise > 0 && snap.discountType === "PERCENTAGE" && snap.discountValue > 0) {
    planDiscountPaise = Math.round((postBenefitPaise * Math.min(100, snap.discountValue)) / 100);
  } else if (postBenefitPaise > 0 && snap.discountType === "FLAT" && snap.discountValue > 0) {
    planDiscountPaise = Math.min(postBenefitPaise, toPaise(snap.discountValue));
  }

  if (snap.maxDiscountPerVisit && snap.maxDiscountPerVisit > 0) {
    planDiscountPaise = Math.min(planDiscountPaise, toPaise(snap.maxDiscountPerVisit));
  }

  const totalDiscountPaise = Math.min(
    eligibleSubtotalPaise,
    freeServiceDiscountPaise + monthlyBenefitPaise + planDiscountPaise
  );

  let benefitType: RedemptionBenefitType = "PERCENTAGE_DISCOUNT";
  const usedComponents = [
    freeServiceDiscountPaise > 0 ? "FREE" : null,
    monthlyBenefitPaise > 0 ? "MONTHLY" : null,
    planDiscountPaise > 0 ? snap.discountType : null,
  ].filter(Boolean);

  if (usedComponents.length > 1) {
    benefitType = "COMBINED";
  } else if (freeServiceDiscountPaise > 0) {
    benefitType = "FREE_SERVICE";
  } else if (monthlyBenefitPaise > 0) {
    benefitType = "MONTHLY_BENEFIT";
  } else if (snap.discountType === "FLAT") {
    benefitType = "FLAT_DISCOUNT";
  } else {
    benefitType = "PERCENTAGE_DISCOUNT";
  }

  if (totalDiscountPaise <= 0) {
    return {
      ...baseResp,
      eligible: false,
      eligibleSubtotal: toRupees(eligibleSubtotalPaise),
      reason: "No discount or benefit balance applies to these items.",
      remainingFreeServices,
    };
  }

  return {
    eligible: true,
    membershipNumber: membership.membershipNumber,
    planName: snap.name,
    eligibleSubtotal: toRupees(eligibleSubtotalPaise),
    discountAmount: toRupees(totalDiscountPaise),
    freeServicesApplied,
    monthlyBenefitApplied,
    benefitType,
    serviceIds: Array.from(serviceIdsSet),
    remainingFreeServices,
  };
}

export async function createMembershipPlan(input: {
  name: string;
  code: string;
  description?: string;
  price: number;
  validityDays: number;
  discountType: MembershipDiscountType;
  discountValue: number;
  maxDiscountPerVisit?: number;
  freeServices?: Array<{ serviceId: string; quantity: number; period?: "TOTAL" | "MONTHLY" }>;
  monthlyBenefits?: Array<{
    code: string;
    title: string;
    description?: string;
    serviceId?: string;
    discountType?: "FREE" | "PERCENTAGE" | "FLAT";
    discountValue?: number;
    monthlyLimit?: number;
  }>;
  eligibilityMode?: MembershipEligibilityMode;
  eligibleServiceIds?: string[];
  excludedServiceIds?: string[];
  isActive?: boolean;
  actorId: string;
}): Promise<IMembershipPlanDocument> {
  await connectToDatabase();

  const resolvedFreeServices = [];
  if (input.freeServices && input.freeServices.length > 0) {
    const svcIds = input.freeServices.map((f) => f.serviceId);
    const docs = await Service.find({ _id: { $in: svcIds } }).select("_id name").lean();
    const svcMap = new Map(docs.map((d) => [d._id.toString(), d.name]));

    for (const f of input.freeServices) {
      const sName = svcMap.get(f.serviceId);
      if (!sName) {
        throw new MembershipHttpError(`Service '${f.serviceId}' not found for free service benefit`, "INVALID_SERVICE", 400);
      }
      resolvedFreeServices.push({
        serviceId: new mongoose.Types.ObjectId(f.serviceId),
        serviceName: sName,
        quantity: f.quantity,
        period: f.period || "TOTAL",
      });
    }
  }

  const plan = await MembershipPlan.create({
    name: input.name.trim(),
    code: input.code.trim().toUpperCase(),
    description: input.description?.trim(),
    price: input.price,
    validityDays: input.validityDays,
    discountType: input.discountType,
    discountValue: input.discountValue,
    maxDiscountPerVisit: input.maxDiscountPerVisit,
    freeServices: resolvedFreeServices,
    monthlyBenefits: (input.monthlyBenefits || []).map((b) => ({
      code: b.code.trim().toUpperCase(),
      title: b.title.trim(),
      description: b.description?.trim(),
      serviceId: b.serviceId ? new mongoose.Types.ObjectId(b.serviceId) : undefined,
      discountType: b.discountType || "FREE",
      discountValue: b.discountValue ?? 0,
      monthlyLimit: b.monthlyLimit ?? 1,
    })),
    eligibilityMode: input.eligibilityMode || "ALL",
    eligibleServiceIds: (input.eligibleServiceIds || []).map((id) => new mongoose.Types.ObjectId(id)),
    excludedServiceIds: (input.excludedServiceIds || []).map((id) => new mongoose.Types.ObjectId(id)),
    isActive: input.isActive !== false,
    createdBy: input.actorId,
    auditLog: [
      {
        action: "CREATED",
        by: input.actorId,
        timestamp: new Date(),
        details: `Created membership plan '${input.name.trim()}' (${input.validityDays} days)`,
      },
    ],
  });

  return plan;
}

export async function subscribeCustomerToPlan(input: {
  customerId: string;
  planId: string;
  purchaseAmount?: number;
  paymentStatus?: MembershipPaymentStatus;
  paymentMethod?: "UPI" | "CASH" | "CARD" | "ONLINE";
  startDate?: Date;
  notes?: string;
  actorId: string;
  actorName?: string;
}): Promise<ICustomerMembershipDocument> {
  await connectToDatabase();

  const [customer, plan] = await Promise.all([
    Customer.findById(input.customerId).lean(),
    MembershipPlan.findById(input.planId).lean(),
  ]);

  if (!customer) {
    throw new MembershipHttpError("Customer not found.", "CUSTOMER_NOT_FOUND", 404);
  }
  if (!plan || !plan.isActive) {
    throw new MembershipHttpError("Membership plan not found or inactive.", "PLAN_UNAVAILABLE", 400);
  }

  const startDate = input.startDate ? new Date(input.startDate) : new Date();
  const expiryDate = new Date(startDate.getTime() + plan.validityDays * 24 * 60 * 60 * 1000);
  const membershipNumber = await getNextMembershipNumber();

  const membership = await CustomerMembership.create({
    membershipNumber,
    customerId: customer._id,
    planId: plan._id,
    planSnapshot: {
      name: plan.name,
      code: plan.code,
      price: plan.price,
      validityDays: plan.validityDays,
      discountType: plan.discountType,
      discountValue: plan.discountValue,
      maxDiscountPerVisit: plan.maxDiscountPerVisit,
      freeServices: plan.freeServices || [],
      monthlyBenefits: plan.monthlyBenefits || [],
      eligibilityMode: plan.eligibilityMode,
      eligibleServiceIds: plan.eligibleServiceIds || [],
      excludedServiceIds: plan.excludedServiceIds || [],
    },
    purchaseAmount: input.purchaseAmount !== undefined ? input.purchaseAmount : plan.price,
    paymentStatus: input.paymentStatus || "PAID",
    paymentMethod: input.paymentMethod,
    startDate,
    expiryDate,
    status: "ACTIVE",
    statusHistory: [
      {
        action: "CREATED",
        newStatus: "ACTIVE",
        performedBy: input.actorId,
        performedByName: input.actorName,
        notes: input.notes?.trim() || `Subscribed to ${plan.name}`,
        timestamp: new Date(),
      },
    ],
    notes: input.notes?.trim(),
    createdBy: input.actorId,
  });

  return membership;
}

export async function renewCustomerMembership(input: {
  membershipId: string;
  amountPaid?: number;
  paymentMethod?: "UPI" | "CASH" | "CARD" | "ONLINE";
  extraDays?: number;
  notes?: string;
  actorId: string;
  actorName?: string;
}): Promise<ICustomerMembershipDocument> {
  await connectToDatabase();
  const membership = await CustomerMembership.findById(input.membershipId);
  if (!membership) {
    throw new MembershipHttpError("Membership not found.", "MEMBERSHIP_NOT_FOUND", 404);
  }
  if (membership.status === "CANCELLED") {
    throw new MembershipHttpError("Cancelled memberships cannot be renewed; create a new subscription.", "MEMBERSHIP_CANCELLED", 409);
  }

  const now = new Date();
  const days = input.extraDays || membership.planSnapshot?.validityDays || 365;
  const previousExpiry = new Date(membership.expiryDate);
  const baseDate = previousExpiry > now ? previousExpiry : now;
  const newExpiry = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);
  const previousStatus = membership.status;

  membership.expiryDate = newExpiry;
  membership.status = "ACTIVE";
  membership.paymentStatus = "PAID";
  membership.renewalHistory.push({
    renewedAt: now,
    previousExpiryDate: previousExpiry,
    newExpiryDate: newExpiry,
    amountPaid: input.amountPaid !== undefined ? input.amountPaid : membership.planSnapshot?.price || 0,
    paymentMethod: input.paymentMethod,
    performedBy: input.actorId,
    notes: input.notes?.trim(),
  });
  membership.statusHistory.push({
    action: "RENEWED",
    previousStatus,
    newStatus: "ACTIVE",
    performedBy: input.actorId,
    performedByName: input.actorName,
    notes: input.notes?.trim() || `Renewed for ${days} days`,
    timestamp: now,
  });

  await membership.save();
  return membership;
}

export async function transitionMembershipStatus(input: {
  membershipId: string;
  targetStatus: MembershipSubscriptionStatus;
  notes?: string;
  actorId: string;
  actorName?: string;
}): Promise<ICustomerMembershipDocument> {
  await connectToDatabase();
  const membership = await CustomerMembership.findById(input.membershipId);
  if (!membership) {
    throw new MembershipHttpError("Membership not found.", "MEMBERSHIP_NOT_FOUND", 404);
  }

  const prev = membership.status;
  if (prev === "CANCELLED" && input.targetStatus !== "CANCELLED") {
    throw new MembershipHttpError("Cancelled membership cannot be reactivated.", "INVALID_STATE_TRANSITION", 409);
  }

  const actionMap: Record<MembershipSubscriptionStatus, "REACTIVATED" | "SUSPENDED" | "CANCELLED" | "EXPIRED"> = {
    ACTIVE: "REACTIVATED",
    SUSPENDED: "SUSPENDED",
    CANCELLED: "CANCELLED",
    EXPIRED: "EXPIRED",
  };

  membership.status = input.targetStatus;
  membership.statusHistory.push({
    action: actionMap[input.targetStatus],
    previousStatus: prev,
    newStatus: input.targetStatus,
    performedBy: input.actorId,
    performedByName: input.actorName,
    notes: input.notes?.trim(),
    timestamp: new Date(),
  });

  await membership.save();
  return membership;
}
