import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getCampaignAnalytics } from "@/lib/campaigns/campaign-service";
import {
  processDueCampaignRecipients,
  simulateCampaignDeliveryUpdates,
} from "@/lib/campaigns/campaign-worker";

export const dynamic = "force-dynamic";

/**
 * GET /api/crm/campaigns/[id]/analytics
 * Fetch real-time recipient delivery/read/skip/failure breakdown for a campaign.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    const analytics = await getCampaignAnalytics(params.id);
    return apiSuccess({ analytics });
  } catch (error: any) {
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized", "FORBIDDEN", 403);
    }
    if (error.message?.includes("Campaign not found")) {
      return apiError("Campaign not found", "NOT_FOUND", 404);
    }
    return apiError("Failed to load campaign analytics", "SERVER_ERROR", 500);
  }
}

/**
 * POST /api/crm/campaigns/[id]/analytics
 * Demo / simulation runner: processes a batch of due recipients for this campaign
 * and simulates delivery/read progression cleanly in Simulation Mode only.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER"]);
    const workerResult = await processDueCampaignRecipients({
      campaignId: params.id,
      batchSize: 25,
    });
    const simResult = await simulateCampaignDeliveryUpdates(params.id);
    const analytics = await getCampaignAnalytics(params.id);

    return apiSuccess({
      workerResult,
      simulatedDeliveryUpdates: simResult,
      analytics,
    });
  } catch (error: any) {
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can run simulation dispatch batches", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to process simulation batch", "BAD_REQUEST", 400);
  }
}
