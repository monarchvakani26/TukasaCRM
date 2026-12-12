process.env.ALLOW_TEST_AUTH = "true";

import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { MembershipPlan } from "@/lib/db/models/MembershipPlan";
import { CustomerMembership } from "@/lib/db/models/CustomerMembership";
import { MembershipOtp } from "@/lib/db/models/MembershipOtp";
import { MembershipRedemption } from "@/lib/db/models/MembershipRedemption";
import { WhatsAppMessageLog } from "@/lib/db/models/WhatsAppMessageLog";
import {
  calculateServerMembershipBenefit,
  createMembershipPlan,
  renewCustomerMembership,
  subscribeCustomerToPlan,
  syncMembershipExpiryStates,
  transitionMembershipStatus,
} from "@/lib/memberships/membership-service";
import {
  consumeOtpAndRedeemMembership,
  requestMembershipOtp,
  verifyMembershipOtp,
} from "@/lib/memberships/otp-service";

let passed = 0;
let failed = 0;

function assert(cond: boolean, name: string, detail?: string) {
  if (cond) {
    console.log(`  ✓ PASS: ${name}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${name}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
}

async function runModule2And3Tests() {
  console.log("\n=== MODULES 2 & 3: MEMBERSHIPS, OTP VERIFICATION & REDEMPTION ===\n");
  await connectToDatabase();
  await Promise.all([
    Customer.init(),
    Service.init(),
    MembershipPlan.init(),
    CustomerMembership.init(),
    MembershipOtp.init(),
    MembershipRedemption.init(),
  ]);

  // Spy on global fetch to guarantee zero external WhatsApp requests
  let externalFetchCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (...args: any[]) => {
    const url = String(args[0] || "");
    if (url.includes("graph.facebook.com")) externalFetchCalls++;
    return origFetch.apply(globalThis, args as any);
  }) as any;

  const suffix = Date.now().toString().slice(-5);
  const ownerId = new mongoose.Types.ObjectId().toString();
  const phone = `94440${suffix}`;
  const createdPlanIds: any[] = [];
  const createdMemIds: any[] = [];
  const createdServiceIds: any[] = [];
  let testCustomer: any;

  try {
    testCustomer = await Customer.create({
      name: `Member Client ${suffix}`,
      phone,
    });

    const [eligibleSvc, excludedSvc] = await Promise.all([
      Service.create({
        name: `QA Haircut ${suffix}`,
        category: "HAIRCUT",
        durationMinutes: 45,
        price: 1000,
      }),
      Service.create({
        name: `QA Excluded Bridal ${suffix}`,
        category: "MAKEUP_BRIDAL",
        durationMinutes: 120,
        price: 5000,
      }),
    ]);
    createdServiceIds.push(eligibleSvc._id, excludedSvc._id);

    // 1. Create Plan with % discount + EXCLUDE rule
    const plan = await createMembershipPlan({
      name: `Gold Test ${suffix}`,
      code: `GOLD_${suffix}`,
      price: 2500,
      validityDays: 30,
      discountType: "PERCENTAGE",
      discountValue: 20,
      maxDiscountPerVisit: 500,
      eligibilityMode: "EXCLUDE",
      excludedServiceIds: [excludedSvc._id.toString()],
      freeServices: [{ serviceId: eligibleSvc._id.toString(), quantity: 1, period: "MONTHLY" }],
      actorId: ownerId,
    });
    createdPlanIds.push(plan._id);
    assert(Boolean(plan._id), "MembershipPlan created cleanly");

    // 2. Subscribe customer & verify TUK-MEM number
    const membership = await subscribeCustomerToPlan({
      customerId: testCustomer._id.toString(),
      planId: plan._id.toString(),
      paymentStatus: "PAID",
      paymentMethod: "UPI",
      actorId: ownerId,
      actorName: "Owner QA",
    });
    createdMemIds.push(membership._id);
    assert(membership.membershipNumber.startsWith("TUK-MEM-"), "Generates unique TUK-MEM-... number");

    // 3. Server-side eligibility: excluded service alone -> ineligible
    const excludedCalc = await calculateServerMembershipBenefit({
      membershipId: membership._id.toString(),
      customerId: testCustomer._id.toString(),
      items: [{ serviceId: excludedSvc._id.toString(), description: excludedSvc.name, quantity: 1, unitPrice: 5000 }],
    });
    assert(!excludedCalc.eligible && excludedCalc.discountAmount === 0, "Rejects excluded service discount server-side");

    // 4. Eligible free service calculation -> ₹1000 free
    const eligibleCalc = await calculateServerMembershipBenefit({
      membershipId: membership._id.toString(),
      customerId: testCustomer._id.toString(),
      items: [{ serviceId: eligibleSvc._id.toString(), description: eligibleSvc.name, quantity: 1, unitPrice: 1000 }],
    });
    assert(eligibleCalc.eligible && eligibleCalc.discountAmount === 1000, "Computes monthly free service saving ₹1000");

    // 5. OTP Request security: Owner sees simulationOtp in dev, Receptionist NEVER sees simulationOtp, hash stored, no plaintext in DB/logs
    const tx1 = `TX-M23-${suffix}-1`;
    const recepReq = await requestMembershipOtp({
      customerId: testCustomer._id.toString(),
      membershipId: membership._id.toString(),
      billingTransactionId: tx1,
      actorId: ownerId,
      actorRole: "RECEPTIONIST",
    });
    assert(!recepReq.simulationOtp, "Plaintext simulationOtp hidden from RECEPTIONIST role");

    // Cooldown enforced within 60s
    let cooldownBlocked = false;
    try {
      await requestMembershipOtp({
        customerId: testCustomer._id.toString(),
        membershipId: membership._id.toString(),
        billingTransactionId: tx1,
        actorId: ownerId,
        actorRole: "OWNER",
      });
    } catch (e: any) {
      cooldownBlocked = e.code === "OTP_COOLDOWN_ACTIVE";
    }
    assert(cooldownBlocked, "60-second resend cooldown blocks rapid OTP re-request");

    // After 61s simulated clock, resend succeeds & invalidates prior OTP
    const tPlus61s = new Date(Date.now() + 61_000);
    const ownerReq = await requestMembershipOtp({
      customerId: testCustomer._id.toString(),
      membershipId: membership._id.toString(),
      billingTransactionId: tx1,
      actorId: ownerId,
      actorRole: "OWNER",
      now: tPlus61s,
    });
    assert(Boolean(ownerReq.simulationOtp && /^\d{6}$/.test(ownerReq.simulationOtp)), "Generates 6-digit OTP in Owner simulation");

    const priorOtpDoc = await MembershipOtp.findById(recepReq.otpId).select("+otpHash").lean();
    const newOtpDoc = await MembershipOtp.findById(ownerReq.otpId).select("+otpHash").lean();
    assert(priorOtpDoc?.status === "INVALIDATED", "Resend invalidates prior PENDING OTP");
    assert(
      Boolean(newOtpDoc?.otpHash && newOtpDoc.otpHash !== ownerReq.simulationOtp),
      "Stores HMAC hash instead of plaintext OTP"
    );

    // 6. Attempt limit & Lockout test on separate transaction
    const txLock = `TX-LOCK-${suffix}`;
    const lockReq = await requestMembershipOtp({
      customerId: testCustomer._id.toString(),
      membershipId: membership._id.toString(),
      billingTransactionId: txLock,
      actorId: ownerId,
      actorRole: "OWNER",
    });
    let lockedOn5th = false;
    for (let i = 1; i <= 5; i++) {
      try {
        await verifyMembershipOtp({
          otpId: lockReq.otpId,
          customerId: testCustomer._id.toString(),
          membershipId: membership._id.toString(),
          billingTransactionId: txLock,
          otpCode: "000000",
          actorId: ownerId,
        });
      } catch (e: any) {
        if (i === 5 && e.code === "OTP_LOCKED") lockedOn5th = true;
      }
    }
    assert(lockedOn5th, "Locks OTP after 5 incorrect verification attempts");

    // 7. 3-minute expiry check
    const txExp = `TX-EXP-${suffix}`;
    const expReq = await requestMembershipOtp({
      customerId: testCustomer._id.toString(),
      membershipId: membership._id.toString(),
      billingTransactionId: txExp,
      actorId: ownerId,
      actorRole: "OWNER",
    });
    let expiredBlocked = false;
    try {
      await verifyMembershipOtp({
        otpId: expReq.otpId,
        customerId: testCustomer._id.toString(),
        membershipId: membership._id.toString(),
        billingTransactionId: txExp,
        otpCode: expReq.simulationOtp!,
        actorId: ownerId,
        now: new Date(Date.now() + 4 * 60_000),
      });
    } catch (e: any) {
      expiredBlocked = e.code === "OTP_EXPIRED";
    }
    assert(expiredBlocked, "Rejects OTP after 3-minute expiry window");

    // 8. Transaction binding check: verifying valid OTP against DIFFERENT billingTransactionId fails
    let wrongTxBlocked = false;
    try {
      await verifyMembershipOtp({
        customerId: testCustomer._id.toString(),
        membershipId: membership._id.toString(),
        billingTransactionId: `TX-WRONG-${suffix}`,
        otpCode: ownerReq.simulationOtp!,
        actorId: ownerId,
      });
    } catch (e: any) {
      wrongTxBlocked = e.code === "OTP_NOT_FOUND";
    }
    assert(wrongTxBlocked, "Prevents OTP use against mismatched billingTransactionId");

    // 9. Verify & Redeem once -> replay & duplicate redemption blocked
    const verRes = await verifyMembershipOtp({
      otpId: ownerReq.otpId,
      customerId: testCustomer._id.toString(),
      membershipId: membership._id.toString(),
      billingTransactionId: tx1,
      otpCode: ownerReq.simulationOtp!,
      actorId: ownerId,
      now: tPlus61s,
    });
    assert(verRes.verified, "Valid 6-digit OTP verifies cleanly");

    const redeemRes = await consumeOtpAndRedeemMembership({
      otpId: verRes.otpId,
      customerId: testCustomer._id.toString(),
      membershipId: membership._id.toString(),
      billingTransactionId: tx1,
      items: [{ serviceId: eligibleSvc._id.toString(), description: eligibleSvc.name, quantity: 1, unitPrice: 1000 }],
      actorId: ownerId,
      actorName: "Owner QA",
      now: tPlus61s,
    });
    assert(redeemRes.redemption.discountAmount === 1000, "Consumes OTP and records MembershipRedemption");

    // Duplicate redemption / OTP replay check
    let dupRedeemBlocked = false;
    try {
      await consumeOtpAndRedeemMembership({
        otpId: verRes.otpId,
        customerId: testCustomer._id.toString(),
        membershipId: membership._id.toString(),
        billingTransactionId: tx1,
        items: [{ serviceId: eligibleSvc._id.toString(), description: eligibleSvc.name, quantity: 1, unitPrice: 1000 }],
        actorId: ownerId,
        now: tPlus61s,
      });
    } catch (e: any) {
      dupRedeemBlocked = e.code === "DUPLICATE_REDEMPTION" || e.code === "OTP_VERIFICATION_REQUIRED";
    }
    assert(dupRedeemBlocked, "Blocks OTP replay and duplicate redemption on same transaction");

    // 10. Expiry evaluation, Renewal, Cancel rules
    const expiredCount = await syncMembershipExpiryStates(new Date(Date.now() + 40 * 24 * 60 * 60_000));
    const afterExpDoc = await CustomerMembership.findById(membership._id).lean();
    assert(expiredCount >= 1 && afterExpDoc?.status === "EXPIRED", "Marks membership EXPIRED after validity elapsed");

    const renewed = await renewCustomerMembership({
      membershipId: membership._id.toString(),
      extraDays: 60,
      actorId: ownerId,
    });
    assert(renewed.status === "ACTIVE" && renewed.renewalHistory.length === 1, "Renews expired membership cleanly");

    const cancelled = await transitionMembershipStatus({
      membershipId: membership._id.toString(),
      targetStatus: "CANCELLED",
      actorId: ownerId,
    });
    assert(cancelled.status === "CANCELLED", "Cancels membership cleanly");

    assert(externalFetchCalls === 0, "Zero external Meta WhatsApp API requests made");
  } finally {
    globalThis.fetch = origFetch;
    if (testCustomer?._id) {
      await MembershipRedemption.deleteMany({ customerId: testCustomer._id });
      await MembershipOtp.deleteMany({ customerId: testCustomer._id });
      await WhatsAppMessageLog.deleteMany({ customerId: testCustomer._id });
      await Customer.deleteOne({ _id: testCustomer._id });
    }
    if (createdMemIds.length) await CustomerMembership.deleteMany({ _id: { $in: createdMemIds } });
    if (createdPlanIds.length) await MembershipPlan.deleteMany({ _id: { $in: createdPlanIds } });
    if (createdServiceIds.length) await Service.deleteMany({ _id: { $in: createdServiceIds } });
    await mongoose.disconnect();
  }

  console.log(`\nModules 2 & 3 Tests: ${passed} passed, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

runModule2And3Tests().catch((err) => {
  console.error("Fatal Modules 2 & 3 test error:", err);
  process.exit(1);
});
