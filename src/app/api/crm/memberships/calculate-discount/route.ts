import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getFeatureConfig } from "@/config/features";
import {
  calculateServerMembershipBenefit,
  MembershipHttpError,
} from "@/lib/memberships/membership-service";
import { z } from "zod";

export const dynamic = "force-dynamic";

const CalculateSchema = z.object({
  membershipId: z.string().min(1),
  customerId: z.string().min(1),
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
});

export async function POST(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    if (!getFeatureConfig().membershipModuleEnabled) {
      return apiError("Membership module is disabled.", "MODULE_DISABLED", 503);
    }

    const body = await req.json().catch(() => null);
    const parsed = CalculateSchema.safeParse(body);
    if (!parsed.success) {
      return apiError("Invalid discount calculation request", "VALIDATION_ERROR", 400, parsed.error.format());
    }

    const result = await calculateServerMembershipBenefit(parsed.data);
    return apiSuccess(result);
  } catch (error: any) {
    if (error instanceof MembershipHttpError) {
      return apiError(error.message, error.code, error.status, error.details);
    }
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to calculate membership benefit", "BAD_REQUEST", 400);
  }
}
