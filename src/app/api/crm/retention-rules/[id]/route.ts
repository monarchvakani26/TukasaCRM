import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import {
  getRetentionRuleById,
  updateRetentionRule,
} from "@/lib/retention/retention-service";
import { z } from "zod";

export const dynamic = "force-dynamic";

const UpdateRuleSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  isActive: z.boolean().optional(),
  templateName: z.string().trim().min(1).optional(),
  templateParameters: z.record(z.any()).optional(),
  cooldownDays: z.number().int().min(7, "Cooldown days must be at least 7").optional(),
  executionTimeIST: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "Execution time must be HH:mm in 24-hour IST format")
    .optional(),
});

/**
 * GET /api/crm/retention-rules/[id]
 * OWNER-only: Retrieve detailed rule configuration and full execution history.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER"]);
    const rule = await getRetentionRuleById(params.id);

    if (!rule) {
      return apiError("Retention rule not found", "NOT_FOUND", 404);
    }

    return apiSuccess({ rule });
  } catch (error: any) {
    if (error.status === 401 || error.message?.includes("UNAUTHORIZED")) {
      return apiError("Authentication required", "UNAUTHORIZED", 401);
    }
    if (error.status === 403 || error.message?.includes("FORBIDDEN")) {
      return apiError("Insufficient permissions. OWNER role required.", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to retrieve retention rule", "INTERNAL_ERROR", 500);
  }
}

/**
 * PATCH /api/crm/retention-rules/[id]
 * OWNER-only: Modify retention rule configuration or toggle active status.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER"]);

    const body = await req.json();
    const parseResult = UpdateRuleSchema.safeParse(body);

    if (!parseResult.success) {
      return apiError(
        parseResult.error.errors[0]?.message || "Invalid update data",
        "VALIDATION_ERROR",
        400
      );
    }

    const updated = await updateRetentionRule(params.id, parseResult.data);
    return apiSuccess({ rule: updated, message: "Retention rule updated successfully." });
  } catch (error: any) {
    if (error.status === 401 || error.message?.includes("UNAUTHORIZED")) {
      return apiError("Authentication required", "UNAUTHORIZED", 401);
    }
    if (error.status === 403 || error.message?.includes("FORBIDDEN")) {
      return apiError("Insufficient permissions. OWNER role required.", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to update retention rule", "BAD_REQUEST", 400);
  }
}
