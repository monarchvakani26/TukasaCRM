import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { listRetentionRules } from "@/lib/retention/retention-service";

export const dynamic = "force-dynamic";

/**
 * GET /api/crm/retention-rules
 * OWNER-only: List all retention automations with execution history and next run times.
 * Automatically seeds default rules safely if not already present.
 */
export async function GET(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER"]);
    const rules = await listRetentionRules();

    return apiSuccess({
      rules,
      totalCount: rules.length,
    });
  } catch (error: any) {
    if (error.status === 401 || error.message?.includes("UNAUTHORIZED")) {
      return apiError("Authentication required", "UNAUTHORIZED", 401);
    }
    if (error.status === 403 || error.message?.includes("FORBIDDEN")) {
      return apiError("Insufficient permissions. OWNER role required.", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to list retention rules", "INTERNAL_ERROR", 500);
  }
}
