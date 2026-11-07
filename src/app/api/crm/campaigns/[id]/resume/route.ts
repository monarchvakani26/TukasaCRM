import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { resumeCampaign } from "@/lib/campaigns/campaign-service";

/**
 * POST /api/crm/campaigns/[id]/resume
 * OWNER-only: Resumes a PAUSED campaign.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await requireAuthUser(["OWNER"]);

    const campaign = await resumeCampaign(
      params.id,
      user.id || user.userId || "OWNER"
    );

    return apiSuccess({
      campaign,
      message: "Campaign successfully resumed",
    });
  } catch (error: any) {
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can manage campaigns", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to resume campaign", "BAD_REQUEST", 400);
  }
}

