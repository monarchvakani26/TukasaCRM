import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { pauseCampaign } from "@/lib/campaigns/campaign-service";

/**
 * POST /api/crm/campaigns/[id]/pause
 * OWNER-only: Pauses a SCHEDULED or PROCESSING campaign.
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

    const campaign = await pauseCampaign(
      params.id,
      user.id || user.userId || "OWNER",
      reason
    );

    return apiSuccess({
      campaign,
      message: "Campaign successfully paused",
    });
  } catch (error: any) {
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can manage campaigns", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to pause campaign", "BAD_REQUEST", 400);
  }
}

