import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { cancelCampaign } from "@/lib/campaigns/campaign-service";

/**
 * POST /api/crm/campaigns/[id]/cancel
 * OWNER-only: Cancels a campaign.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await requireAuthUser(["OWNER"]);
    let reason: string | undefined;
    try {
      const body = await req.json();
      reason = body.reason;
    } catch {
      // Body is optional
    }

    const campaign = await cancelCampaign(
      params.id,
      user.id || user.userId || "OWNER",
      reason
    );

    return apiSuccess({
      campaign,
      message: "Campaign successfully cancelled",
    });
  } catch (error: any) {
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can manage campaigns", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to cancel campaign", "BAD_REQUEST", 400);
  }
}

