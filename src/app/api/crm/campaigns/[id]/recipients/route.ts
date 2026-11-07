import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";

/**
 * GET /api/crm/campaigns/[id]/recipients
 * List persisted recipients for a prepared campaign
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const campaign = await WhatsAppCampaign.findById(params.id);
    if (!campaign) {
      return apiError("Campaign not found", "NOT_FOUND", 404);
    }

    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status");
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "50", 10)));
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const skip = (page - 1) * limit;

    const filter: Record<string, any> = { campaignId: campaign._id };
    if (status) {
      filter.status = status;
    }

    const [recipients, total] = await Promise.all([
      WhatsAppCampaignRecipient.find(filter)
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limit)
        .populate("customerId", "name phone email gender tags totalVisits totalSpend")
        .lean(),
      WhatsAppCampaignRecipient.countDocuments(filter),
    ]);

    return apiSuccess({
      campaignId: campaign._id.toString(),
      isImmutable: campaign.isImmutable,
      status: campaign.status,
      recipients,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error: any) {
    console.error("List campaign recipients error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can view campaign recipients", "FORBIDDEN", 403);
    }
    return apiError("Failed to fetch campaign recipients", "SERVER_ERROR", 500);
  }
}

