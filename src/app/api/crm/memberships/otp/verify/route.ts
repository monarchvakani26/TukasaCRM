import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { MembershipHttpError } from "@/lib/memberships/membership-service";
import { verifyMembershipOtp } from "@/lib/memberships/otp-service";
import { z } from "zod";

export const dynamic = "force-dynamic";

const VerifyOtpSchema = z.object({
  otpId: z.string().optional(),
  customerId: z.string().min(1),
  membershipId: z.string().min(1),
  billingTransactionId: z.string().trim().min(4).max(120),
  otpCode: z.string().trim().min(4).max(10),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    const body = await req.json().catch(() => null);
    const parsed = VerifyOtpSchema.safeParse(body);
    if (!parsed.success) {
      return apiError("Invalid OTP verification payload", "VALIDATION_ERROR", 400, parsed.error.format());
    }

    const result = await verifyMembershipOtp({
      ...parsed.data,
      actorId: (user as any).id || (user as any).userId || "STAFF",
    });

    return apiSuccess(result);
  } catch (error: any) {
    if (error instanceof MembershipHttpError) {
      return apiError(error.message, error.code, error.status, error.details);
    }
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to verify membership OTP", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to verify OTP", "BAD_REQUEST", 400);
  }
}
