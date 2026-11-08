import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { prepareCampaignSnapshot } from "@/lib/campaigns/campaign-service";

/**
 * POST /api/crm/campaigns/[id]/prepare
 * Generates the permanent recipient snapshot for a campaign, locks the campaign as immutable,
 * and sets status to SCHEDULED.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const authUser = await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const result = await prepareCampaignSnapshot(
      params.id,
      (authUser as any).id || (authUser as any).userId || "OWNER"
    );

    return apiSuccess({
      campaign: result.campaign,
      recipientCount: result.recipientCount,
      breakdown: result.breakdown,
      alreadyPrepared: result.alreadyPrepared,
      message: result.alreadyPrepared
        ? "Campaign was already prepared and locked."
        : `Audience snapshot generated with ${result.recipientCount} recipients. Campaign is now locked and scheduled.`,
    });
  } catch (error: any) {
    console.error("Prepare campaign snapshot error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can prepare marketing campaigns", "FORBIDDEN", 403);
    }
    if (error.message?.includes("Campaign not found")) {
      return apiError("Campaign not found", "NOT_FOUND", 404);
    }
    if (error.message?.includes("Only DRAFT campaigns") || error.message?.includes("already locked")) {
      return apiError(error.message, "CAMPAIGN_IMMUTABLE", 409);
    }
    return apiError(error.message || "Failed to prepare campaign snapshot", "BAD_REQUEST", 400);
  }
}

