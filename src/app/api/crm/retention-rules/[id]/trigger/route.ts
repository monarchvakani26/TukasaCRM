import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { RetentionRule } from "@/lib/db/models/RetentionRule";
import { evaluateSingleRetentionRule } from "@/lib/retention/retention-evaluator";

export const dynamic = "force-dynamic";

/**
 * POST /api/crm/retention-rules/[id]/trigger
 * OWNER-only: Manually trigger evaluation of a specific retention rule.
 * Still strictly enforces marketing consent, cooldown, and duplicate prevention guards.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const authUser = await requireAuthUser(["OWNER"]);

    const rule = await RetentionRule.findById(params.id);
    if (!rule) {
      return apiError("Retention rule not found", "NOT_FOUND", 404);
    }

    const result = await evaluateSingleRetentionRule(rule, {
      evalDate: new Date(),
      ownerId: authUser.userId,
      force: true, // Force evaluation even if isActive is false, for owner test trigger
    });

    return apiSuccess({
      result,
      message: result.campaignCreated
        ? `Evaluation complete: Campaign created with ${result.eligibleCount} eligible recipients.`
        : `Evaluation complete: ${result.eligibleCount} eligible customers found.`,
    });
  } catch (error: any) {
    if (error.status === 401 || error.message?.includes("UNAUTHORIZED")) {
      return apiError("Authentication required", "UNAUTHORIZED", 401);
    }
    if (error.status === 403 || error.message?.includes("FORBIDDEN")) {
      return apiError("Insufficient permissions. OWNER role required.", "FORBIDDEN", 403);
    }
    return apiError(
      error.message || "Failed to trigger retention rule evaluation",
      "BAD_REQUEST",
      400
    );
  }
}
