import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { MembershipHttpError } from "@/lib/memberships/membership-service";
import { requestMembershipOtp } from "@/lib/memberships/otp-service";
import { z } from "zod";

export const dynamic = "force-dynamic";

const RequestOtpSchema = z.object({
  customerId: z.string().min(1),
  membershipId: z.string().min(1),
  billingTransactionId: z.string().trim().min(4).max(120),
  invoiceId: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    const body = await req.json().catch(() => null);
    const parsed = RequestOtpSchema.safeParse(body);
    if (!parsed.success) {
      return apiError("Invalid OTP request payload", "VALIDATION_ERROR", 400, parsed.error.format());
    }

    const result = await requestMembershipOtp({
      ...parsed.data,
      actorId: (user as any).id || (user as any).userId || "STAFF",
      actorName: user.name || user.email,
      actorRole: user.role,
    });

    return apiSuccess(result, 201);
  } catch (error: any) {
    if (error instanceof MembershipHttpError) {
      return apiError(error.message, error.code, error.status, error.details);
    }
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to request membership OTP", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to generate OTP", "BAD_REQUEST", 400);
  }
}
