import crypto from "crypto";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { CustomerMembership } from "@/lib/db/models/CustomerMembership";
import { MembershipOtp, IMembershipOtpDocument } from "@/lib/db/models/MembershipOtp";
import { MembershipRedemption, IMembershipRedemptionDocument } from "@/lib/db/models/MembershipRedemption";
import { getFeatureConfig } from "@/config/features";
import { env } from "@/config/env";
import { sendWhatsAppTemplateMessage } from "@/lib/whatsapp/client";
import {
  CalculateMembershipBenefitLineItem,
  calculateServerMembershipBenefit,
  getCurrentKolkataYearMonth,
  MembershipHttpError,
} from "./membership-service";
import { UserRole } from "@/types/models";

export const OTP_EXPIRY_MS = 3 * 60 * 1000; // 3 minutes
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
export const OTP_MAX_ATTEMPTS = 5;

function getOtpHmacSecret(): string {
  return process.env.OTP_HASH_SECRET?.trim() || env.NEXTAUTH_SECRET || "tukasa_dev_otp_secret";
}

/**
 * Cryptographic binding of OTP to exact (customerId, membershipId, billingTransactionId).
 * Never stores plaintext OTP.
 */
export function hashMembershipOtp(
  otpCode: string,
  binding: { customerId: string; membershipId: string; billingTransactionId: string }
): string {
  const payload = [
    otpCode.trim(),
    binding.customerId.trim(),
    binding.membershipId.trim(),
    binding.billingTransactionId.trim(),
  ].join("|");
  return crypto.createHmac("sha256", getOtpHmacSecret()).update(payload).digest("hex");
}

function timingSafeHexEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function requestMembershipOtp(input: {
  customerId: string;
  membershipId: string;
  billingTransactionId: string;
  invoiceId?: string;
  actorId: string;
  actorName?: string;
  actorRole: UserRole;
  now?: Date;
}): Promise<{
  otpId: string;
  expiresAt: string;
  cooldownUntil: string;
  deliveryMode: "SIMULATION" | "LIVE";
  simulationOtp?: string;
}> {
  const features = getFeatureConfig();
  if (!features.membershipModuleEnabled) {
    throw new MembershipHttpError("Membership module is disabled.", "MODULE_DISABLED", 503);
  }
  if (features.membershipOtpMode !== "simulation" && !features.whatsappRealSending) {
    throw new MembershipHttpError(
      "Live OTP provider is disabled; simulation mode is required.",
      "OTP_PROVIDER_DISABLED",
      503
    );
  }

  const now = input.now ?? new Date();
  const txId = input.billingTransactionId.trim();
  if (!txId || txId.length < 4) {
    throw new MembershipHttpError(
      "A valid billingTransactionId is required for OTP binding.",
      "INVALID_TRANSACTION_ID",
      400
    );
  }

  await connectToDatabase();

  const [customer, membership] = await Promise.all([
    Customer.findById(input.customerId).lean(),
    CustomerMembership.findById(input.membershipId).lean(),
  ]);

  if (!customer) {
    throw new MembershipHttpError("Customer not found.", "CUSTOMER_NOT_FOUND", 404);
  }
  if (!membership) {
    throw new MembershipHttpError("Membership subscription not found.", "MEMBERSHIP_NOT_FOUND", 404);
  }
  if (membership.customerId.toString() !== customer._id.toString()) {
    throw new MembershipHttpError("Membership does not belong to customer.", "MEMBERSHIP_CUSTOMER_MISMATCH", 403);
  }
  if (membership.status !== "ACTIVE" || now >= new Date(membership.expiryDate)) {
    throw new MembershipHttpError("Membership is not active or has expired.", "MEMBERSHIP_INACTIVE", 409);
  }

  // Prevent OTP request if this billing transaction already redeemed this membership
  const existingRedemption = await MembershipRedemption.findOne({
    membershipId: membership._id,
    billingTransactionId: txId,
  }).lean();
  if (existingRedemption) {
    throw new MembershipHttpError(
      "Membership discount has already been redeemed for this billing transaction.",
      "DUPLICATE_REDEMPTION",
      409
    );
  }

  // Enforce 60-second resend cooldown on existing OTPs for this transaction
  const latestForTx = await MembershipOtp.findOne({
    membershipId: membership._id,
    billingTransactionId: txId,
    status: { $in: ["PENDING", "VERIFIED"] },
  })
    .sort({ createdAt: -1 })
    .lean();

  if (latestForTx && now < new Date(latestForTx.cooldownUntil)) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((new Date(latestForTx.cooldownUntil).getTime() - now.getTime()) / 1000)
    );
    throw new MembershipHttpError(
      `Please wait ${retryAfterSeconds}s before requesting another OTP.`,
      "OTP_COOLDOWN_ACTIVE",
      429,
      { retryAfterSeconds }
    );
  }

  // Invalidate any prior unconsumed OTPs for the same (membershipId, billingTransactionId)
  await MembershipOtp.updateMany(
    {
      membershipId: membership._id,
      billingTransactionId: txId,
      status: { $in: ["PENDING", "VERIFIED"] },
    },
    {
      $set: { status: "INVALIDATED" },
      $push: {
        auditLog: {
          event: "INVALIDATED_PRIOR",
          actorId: input.actorId,
          timestamp: now,
          details: "Superseded by new OTP request",
        },
      },
    }
  );

  // Generate 6-digit OTP (100000 - 999999)
  const rawOtp = String(crypto.randomInt(100000, 1000000));
  const otpHash = hashMembershipOtp(rawOtp, {
    customerId: customer._id.toString(),
    membershipId: membership._id.toString(),
    billingTransactionId: txId,
  });

  const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MS);
  const cooldownUntil = new Date(now.getTime() + OTP_RESEND_COOLDOWN_MS);

  // Simulated WhatsApp dispatch (masked OTP in template parameters; zero plaintext OTP logged)
  let messageLogId: mongoose.Types.ObjectId | undefined;
  try {
    const waRes = await sendWhatsAppTemplateMessage({
      recipientPhone: customer.phone,
      templateName: "membership_otp",
      customerId: customer._id.toString(),
      bypassConsentCheck: true, // Transactional security OTP
      messageCategory: "TRANSACTIONAL",
      idempotencyKey: `mem_otp_${membership._id.toString()}_${txId}_${now.getTime()}`,
      parameters: {
        customerName: customer.name || "Member",
        membershipNumber: membership.membershipNumber,
        otpMask: "******",
        expiryMinutes: 3,
      },
    });
    if (waRes.messageId) {
      messageLogId = new mongoose.Types.ObjectId(waRes.messageId);
    }
  } catch (err) {
    console.error("Non-blocking simulated OTP log error:", err instanceof Error ? err.message : err);
  }

  const otpDoc = await MembershipOtp.create({
    customerId: customer._id,
    membershipId: membership._id,
    billingTransactionId: txId,
    invoiceId: input.invoiceId ? new mongoose.Types.ObjectId(input.invoiceId) : undefined,
    otpHash,
    purpose: "MEMBERSHIP_REDEMPTION",
    attempts: 0,
    maxAttempts: OTP_MAX_ATTEMPTS,
    expiresAt,
    cooldownUntil,
    status: "PENDING",
    deliveryMode: "SIMULATION",
    messageLogId,
    requestedBy: input.actorId,
    requestedByName: input.actorName,
    auditLog: [
      {
        event: "REQUESTED",
        actorId: input.actorId,
        timestamp: now,
        details: `Simulated OTP generated for ${membership.membershipNumber} (tx: ${txId})`,
      },
    ],
  });

  // Expose simulated OTP ONLY inside authorized dev/demo interface for OWNER
  const exposeDemoOtp = features.demoOtpInspectorAllowed && input.actorRole === "OWNER";

  return {
    otpId: otpDoc._id.toString(),
    expiresAt: expiresAt.toISOString(),
    cooldownUntil: cooldownUntil.toISOString(),
    deliveryMode: "SIMULATION",
    ...(exposeDemoOtp ? { simulationOtp: rawOtp } : {}),
  };
}

export async function verifyMembershipOtp(input: {
  otpId?: string;
  customerId: string;
  membershipId: string;
  billingTransactionId: string;
  otpCode: string;
  actorId: string;
  now?: Date;
}): Promise<{
  verified: true;
  otpId: string;
  verifiedAt: string;
}> {
  const now = input.now ?? new Date();
  const txId = input.billingTransactionId.trim();
  const cleanCode = input.otpCode.trim();

  if (!/^\d{6}$/.test(cleanCode)) {
    throw new MembershipHttpError("OTP must be a 6-digit numeric code.", "INVALID_OTP_FORMAT", 400);
  }

  await connectToDatabase();

  const query: Record<string, any> = {
    customerId: input.customerId,
    membershipId: input.membershipId,
    billingTransactionId: txId,
  };
  if (input.otpId) {
    query._id = input.otpId;
  }

  const otpDoc = await MembershipOtp.findOne(query)
    .select("+otpHash")
    .sort({ createdAt: -1 });

  if (!otpDoc) {
    throw new MembershipHttpError(
      "No matching OTP found for this customer, membership, and billing transaction.",
      "OTP_NOT_FOUND",
      404
    );
  }

  if (otpDoc.status === "CONSUMED") {
    otpDoc.auditLog.push({
      event: "REPLAY_BLOCKED",
      actorId: input.actorId,
      timestamp: now,
      details: "Attempted reuse of already consumed OTP",
    });
    await otpDoc.save();
    throw new MembershipHttpError("This OTP has already been used.", "OTP_ALREADY_USED", 409);
  }

  if (otpDoc.status === "VERIFIED") {
    throw new MembershipHttpError("This OTP is already verified and awaiting redemption.", "OTP_ALREADY_VERIFIED", 409);
  }

  if (otpDoc.status === "INVALIDATED") {
    throw new MembershipHttpError("This OTP was superseded or invalidated. Request a new code.", "OTP_INVALIDATED", 409);
  }

  if (otpDoc.status === "LOCKED" || otpDoc.attempts >= otpDoc.maxAttempts) {
    throw new MembershipHttpError(
      "Maximum incorrect OTP attempts exceeded. Request a new OTP.",
      "OTP_LOCKED",
      429
    );
  }

  if (otpDoc.status === "EXPIRED" || now > new Date(otpDoc.expiresAt)) {
    if (otpDoc.status !== "EXPIRED") {
      otpDoc.status = "EXPIRED";
      otpDoc.auditLog.push({
        event: "EXPIRED",
        actorId: input.actorId,
        timestamp: now,
        details: "OTP exceeded 3-minute validity window",
      });
      await otpDoc.save();
    }
    throw new MembershipHttpError("This OTP has expired. Please request a new code.", "OTP_EXPIRED", 410);
  }

  const candidateHash = hashMembershipOtp(cleanCode, {
    customerId: input.customerId,
    membershipId: input.membershipId,
    billingTransactionId: txId,
  });

  if (!timingSafeHexEquals(candidateHash, otpDoc.otpHash)) {
    const nextAttempts = otpDoc.attempts + 1;
    const locked = nextAttempts >= otpDoc.maxAttempts;
    otpDoc.attempts = nextAttempts;
    if (locked) {
      otpDoc.status = "LOCKED";
      otpDoc.auditLog.push({
        event: "LOCKED",
        actorId: input.actorId,
        timestamp: now,
        details: `Locked after ${nextAttempts} incorrect attempts`,
      });
    } else {
      otpDoc.auditLog.push({
        event: "ATTEMPT_FAILED",
        actorId: input.actorId,
        timestamp: now,
        details: `Incorrect OTP attempt ${nextAttempts}/${otpDoc.maxAttempts}`,
      });
    }
    await otpDoc.save();

    throw new MembershipHttpError(
      locked
        ? "Maximum 5 incorrect attempts reached. This OTP is locked."
        : `Incorrect OTP. ${otpDoc.maxAttempts - nextAttempts} attempt(s) remaining.`,
      locked ? "OTP_LOCKED" : "INVALID_OTP",
      locked ? 429 : 400,
      { remainingAttempts: Math.max(0, otpDoc.maxAttempts - nextAttempts) }
    );
  }

  // Atomic PENDING -> VERIFIED transition
  const verifiedDoc = await MembershipOtp.findOneAndUpdate(
    {
      _id: otpDoc._id,
      status: "PENDING",
      expiresAt: { $gt: now },
      attempts: { $lt: otpDoc.maxAttempts },
    },
    {
      $set: { status: "VERIFIED", verifiedAt: now },
      $push: {
        auditLog: {
          event: "VERIFIED",
          actorId: input.actorId,
          timestamp: now,
          details: "6-digit OTP verified and locked to billing transaction",
        },
      },
    },
    { new: true }
  );

  if (!verifiedDoc) {
    throw new MembershipHttpError("OTP state changed concurrently; please retry.", "OTP_STATE_CONFLICT", 409);
  }

  return {
    verified: true,
    otpId: verifiedDoc._id.toString(),
    verifiedAt: now.toISOString(),
  };
}

export async function consumeOtpAndRedeemMembership(input: {
  otpId: string;
  customerId: string;
  membershipId: string;
  billingTransactionId: string;
  invoiceId?: string;
  items: CalculateMembershipBenefitLineItem[];
  applyFreeServices?: boolean;
  selectedMonthlyBenefitCode?: string;
  notes?: string;
  actorId: string;
  actorName?: string;
  now?: Date;
}): Promise<{
  redemption: IMembershipRedemptionDocument;
  benefit: Awaited<ReturnType<typeof calculateServerMembershipBenefit>>;
}> {
  const now = input.now ?? new Date();
  const txId = input.billingTransactionId.trim();
  await connectToDatabase();

  // 1. Prevent duplicate redemption on the same transaction or invoice BEFORE consuming OTP
  const existingTxRedemption = await MembershipRedemption.findOne({
    $or: [
      { membershipId: input.membershipId, billingTransactionId: txId },
      ...(input.invoiceId ? [{ invoiceId: input.invoiceId }] : []),
    ],
  }).lean();

  if (existingTxRedemption) {
    throw new MembershipHttpError(
      "Membership discount has already been redeemed for this transaction or invoice.",
      "DUPLICATE_REDEMPTION",
      409
    );
  }

  // 2. Server-side benefit eligibility & discount calculation (must succeed before OTP consumption)
  const benefit = await calculateServerMembershipBenefit({
    membershipId: input.membershipId,
    customerId: input.customerId,
    items: input.items,
    applyFreeServices: input.applyFreeServices,
    selectedMonthlyBenefitCode: input.selectedMonthlyBenefitCode,
    now,
  });

  if (!benefit.eligible || benefit.discountAmount <= 0) {
    throw new MembershipHttpError(
      benefit.reason || "Membership discount is not eligible for this transaction.",
      "MEMBERSHIP_NOT_ELIGIBLE",
      400
    );
  }

  // 3. Atomic one-time OTP consumption bound strictly to (customerId, membershipId, billingTransactionId)
  const consumedOtp: IMembershipOtpDocument | null = await MembershipOtp.findOneAndUpdate(
    {
      _id: input.otpId,
      customerId: input.customerId,
      membershipId: input.membershipId,
      billingTransactionId: txId,
      status: "VERIFIED",
      expiresAt: { $gt: now },
    },
    {
      $set: {
        status: "CONSUMED",
        consumedAt: now,
        ...(input.invoiceId ? { invoiceId: new mongoose.Types.ObjectId(input.invoiceId) } : {}),
      },
      $push: {
        auditLog: {
          event: "CONSUMED",
          actorId: input.actorId,
          timestamp: now,
          details: `Redeemed ₹${benefit.discountAmount} discount`,
        },
      },
    },
    { new: true }
  );

  if (!consumedOtp) {
    // Audit potential replay / expired / mismatched transaction binding attempt
    await MembershipOtp.updateOne(
      { _id: input.otpId },
      {
        $push: {
          auditLog: {
            event: "REPLAY_BLOCKED",
            actorId: input.actorId,
            timestamp: now,
            details: `Rejected redemption attempt (tx: ${txId})`,
          },
        },
      }
    ).catch(() => {});

    throw new MembershipHttpError(
      "A valid, verified, unconsumed OTP bound to this billing transaction is required.",
      "OTP_VERIFICATION_REQUIRED",
      403
    );
  }

  // 4. Create immutable MembershipRedemption record
  const membership = await CustomerMembership.findById(input.membershipId);
  if (!membership) {
    throw new MembershipHttpError("Membership not found.", "MEMBERSHIP_NOT_FOUND", 404);
  }

  let redemption: IMembershipRedemptionDocument;
  try {
    redemption = await MembershipRedemption.create({
      membershipId: membership._id,
      customerId: membership.customerId,
      planId: membership.planId,
      invoiceId: input.invoiceId ? new mongoose.Types.ObjectId(input.invoiceId) : undefined,
      billingTransactionId: txId,
      otpId: consumedOtp._id,
      benefitType: benefit.benefitType,
      eligibleSubtotal: benefit.eligibleSubtotal,
      discountAmount: benefit.discountAmount,
      serviceIds: benefit.serviceIds
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(id)),
      freeServicesApplied: benefit.freeServicesApplied.map((f) => ({
        serviceId: new mongoose.Types.ObjectId(f.serviceId),
        serviceName: f.serviceName,
        quantity: f.quantity,
        valueSaved: f.valueSaved,
      })),
      monthlyBenefitApplied: benefit.monthlyBenefitApplied,
      redeemedBy: input.actorId,
      redeemedByName: input.actorName,
      redeemedAt: now,
      notes: input.notes?.trim(),
    });
  } catch (err: any) {
    if (err?.code === 11000) {
      throw new MembershipHttpError(
        "Duplicate membership redemption blocked.",
        "DUPLICATE_REDEMPTION",
        409
      );
    }
    throw err;
  }

  // 5. Update membership usage & savings balances
  const yearMonth = getCurrentKolkataYearMonth(now);
  for (const fsApplied of benefit.freeServicesApplied) {
    let usageRow = membership.freeServiceUsage.find(
      (u) => u.serviceId.toString() === fsApplied.serviceId
    );
    if (!usageRow) {
      membership.freeServiceUsage.push({
        serviceId: new mongoose.Types.ObjectId(fsApplied.serviceId),
        totalUsed: fsApplied.quantity,
        monthlyUsed: { [yearMonth]: fsApplied.quantity },
      });
    } else {
      usageRow.totalUsed = (usageRow.totalUsed || 0) + fsApplied.quantity;
      usageRow.monthlyUsed = {
        ...(usageRow.monthlyUsed || {}),
        [yearMonth]: (usageRow.monthlyUsed?.[yearMonth] || 0) + fsApplied.quantity,
      };
    }
  }

  if (benefit.monthlyBenefitApplied) {
    const code = benefit.monthlyBenefitApplied.benefitCode;
    const mRow = membership.monthlyBenefitUsage.find((u) => u.benefitCode === code);
    if (!mRow) {
      membership.monthlyBenefitUsage.push({
        benefitCode: code,
        monthlyUsed: { [yearMonth]: 1 },
      });
    } else {
      mRow.monthlyUsed = {
        ...(mRow.monthlyUsed || {}),
        [yearMonth]: (mRow.monthlyUsed?.[yearMonth] || 0) + 1,
      };
    }
  }

  membership.totalSavings = Math.round(((membership.totalSavings || 0) + benefit.discountAmount) * 100) / 100;
  membership.redemptionCount = (membership.redemptionCount || 0) + 1;
  membership.markModified("freeServiceUsage");
  membership.markModified("monthlyBenefitUsage");
  await membership.save();

  return { redemption, benefit };
}
