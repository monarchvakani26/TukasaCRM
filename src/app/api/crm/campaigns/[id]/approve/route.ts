import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { approveAndPrepareCampaign } from "@/lib/campaigns/campaign-service";
import { z } from "zod";

export const dynamic = "force-dynamic";

const ApproveSchema = z.object({
  confirmApproval: z.boolean(),
  approvalNote: z.string().trim().max(500).optional(),
  launchNow: z.boolean().optional().default(true),
});

/**
 * POST /api/crm/campaigns/[id]/approve
 * Mandatory final admin confirmation before locking audience & scheduling dispatch.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const authUser = await requireAuthUser(["OWNER"]);
    const body = await req.json().catch(() => null);
    const parsed = ApproveSchema.safeParse(body);

    if (!parsed.success) {
      return apiError("Invalid approval payload", "VALIDATION_ERROR", 400, parsed.error.format());
    }

    const result = await approveAndPrepareCampaign({
      campaignId: params.id,
      approvedBy: (authUser as any).id || (authUser as any).userId || "OWNER",
      confirmApproval: parsed.data.confirmApproval,
      approvalNote: parsed.data.approvalNote,
      launchNow: parsed.data.launchNow,
    });

    return apiSuccess({
      campaign: result.campaign,
      recipientCount: result.recipientCount,
      breakdown: result.breakdown,
      alreadyPrepared: result.alreadyPrepared,
      message: `Campaign approved by admin and scheduled with ${result.recipientCount} opted-in recipients.`,
    });
  } catch (error: any) {
    if (error.message?.includes("ADMIN_CONFIRMATION_REQUIRED")) {
      return apiError(error.message, "ADMIN_CONFIRMATION_REQUIRED", 400);
    }
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can approve marketing campaigns", "FORBIDDEN", 403);
    }
    if (error.message?.includes("Campaign not found")) {
      return apiError("Campaign not found", "NOT_FOUND", 404);
    }
    return apiError(error.message || "Failed to approve campaign", "BAD_REQUEST", 400);
  }
}
