import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { updateCampaignDraft, deleteCampaignDraft } from "@/lib/campaigns/campaign-service";
import { calculateAudienceBreakdown } from "@/lib/segments/query-builder";
import { z } from "zod";

const UpdateCampaignSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  offerTitle: z.string().trim().max(140).optional(),
  offerDescription: z.string().trim().max(500).optional(),
  messageContent: z.string().trim().max(2000).optional(),
  campaignStartDate: z.string().optional().nullable(),
  campaignEndDate: z.string().optional().nullable(),
  audienceMode: z.enum(["ALL_ELIGIBLE", "ACTIVE_MEMBERS", "EXPIRING_MEMBERS", "CUSTOM"]).optional(),
  rateLimitPerSecond: z.number().int().min(1).max(10).optional(),
  templateName: z.string().trim().min(1).optional(),
  templateLanguage: z.string().trim().optional(),
  templateParameters: z.record(z.any()).optional(),
  audienceFilter: z.record(z.any()).optional(),
  scheduledFor: z.string().datetime().optional().nullable(),
});

/**
 * GET /api/crm/campaigns/[id]
 * Retrieve campaign details and breakdown
 */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const campaign = await WhatsAppCampaign.findById(params.id)
      .populate("createdBy", "name email");

    if (!campaign) {
      return apiError("Campaign not found", "NOT_FOUND", 404);
    }

    const breakdown = await calculateAudienceBreakdown(campaign.audienceFilter || {});

    return apiSuccess({
      campaign,
      breakdown,
    });
  } catch (error: any) {
    console.error("Get campaign error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can view marketing campaigns", "FORBIDDEN", 403);
    }
    return apiError("Failed to fetch campaign", "SERVER_ERROR", 500);
  }
}

/**
 * PUT /api/crm/campaigns/[id]
 * Update a DRAFT campaign
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const authUser = await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const body = await req.json().catch(() => null);
    if (!body) {
      return apiError("Invalid request body", "BAD_REQUEST", 400);
    }

    const parsed = UpdateCampaignSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "Invalid update data",
        "VALIDATION_ERROR",
        400,
        parsed.error.errors.map((e) => ({ field: e.path.join("."), message: e.message }))
      );
    }

    const { campaign, breakdown } = await updateCampaignDraft(params.id, {
      ...parsed.data,
      updatedBy: authUser.userId,
    });

    return apiSuccess({
      campaign,
      breakdown,
      message: "Campaign updated successfully",
    });
  } catch (error: any) {
    console.error("Update campaign error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can update marketing campaigns", "FORBIDDEN", 403);
    }
    if (error.message?.includes("cannot be edited") || error.message?.includes("Only mutable DRAFT")) {
      return apiError(error.message, "CAMPAIGN_IMMUTABLE", 409);
    }
    return apiError(error.message || "Failed to update campaign", "BAD_REQUEST", 400);
  }
}

/**
 * DELETE /api/crm/campaigns/[id]
 * Delete a DRAFT campaign
 */
export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const result = await deleteCampaignDraft(params.id);

    return apiSuccess({
      deletedId: result.deletedId,
      message: "Campaign successfully deleted",
    });
  } catch (error: any) {
    console.error("Delete campaign error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can delete marketing campaigns", "FORBIDDEN", 403);
    }
    if (error.message?.includes("Cannot delete campaign")) {
      return apiError(error.message, "CAMPAIGN_IMMUTABLE", 409);
    }
    return apiError(error.message || "Failed to delete campaign", "BAD_REQUEST", 400);
  }
}

