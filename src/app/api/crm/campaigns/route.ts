import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { createCampaignDraft } from "@/lib/campaigns/campaign-service";
import { z } from "zod";

const CreateCampaignSchema = z.object({
  name: z.string().trim().min(2, "Campaign name must be at least 2 characters").max(120),
  description: z.string().trim().max(500).optional(),
  offerTitle: z.string().trim().max(140).optional(),
  offerDescription: z.string().trim().max(500).optional(),
  messageContent: z.string().trim().max(2000).optional(),
  campaignStartDate: z.string().optional().nullable(),
  campaignEndDate: z.string().optional().nullable(),
  audienceMode: z.enum(["ALL_ELIGIBLE", "ACTIVE_MEMBERS", "EXPIRING_MEMBERS", "CUSTOM"]).optional(),
  rateLimitPerSecond: z.number().int().min(1).max(10).optional(),
  templateName: z.string().trim().min(1, "Template name is required"),
  templateLanguage: z.string().trim().default("en"),
  templateParameters: z.record(z.any()).default({}),
  audienceFilter: z.record(z.any()).optional(),
  scheduledFor: z.string().datetime().optional().nullable(),
  creationIdempotencyKey: z.string().trim().max(100).optional(),
});

/**
 * GET /api/crm/campaigns
 * List marketing campaigns with status filter, sorting and pagination
 */
export async function GET(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status");
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "50", 10)));
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const skip = (page - 1) * limit;

    const filter: Record<string, any> = {};
    if (status) {
      filter.status = status;
    }

    const [campaigns, total] = await Promise.all([
      WhatsAppCampaign.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate("createdBy", "name email")
        .lean(),
      WhatsAppCampaign.countDocuments(filter),
    ]);

    return apiSuccess({
      campaigns,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error: any) {
    console.error("List campaigns error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can access marketing campaigns", "FORBIDDEN", 403);
    }
    return apiError("Failed to fetch campaigns", "SERVER_ERROR", 500);
  }
}

/**
 * POST /api/crm/campaigns
 * Create a new marketing campaign draft
 */
export async function POST(req: NextRequest) {
  try {
    const authUser = await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const body = await req.json().catch(() => null);
    if (!body) {
      return apiError("Invalid request body", "BAD_REQUEST", 400);
    }

    const parsed = CreateCampaignSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "Invalid campaign configuration",
        "VALIDATION_ERROR",
        400,
        parsed.error.errors.map((e) => ({ field: e.path.join("."), message: e.message }))
      );
    }

    const { campaign, breakdown, isExisting } = await createCampaignDraft({
      ...parsed.data,
      campaignStartDate: parsed.data.campaignStartDate || undefined,
      campaignEndDate: parsed.data.campaignEndDate || undefined,
      scheduledFor: parsed.data.scheduledFor || undefined,
      createdBy: (authUser as any).id || (authUser as any).userId,
    });

    return apiSuccess(
      {
        campaign,
        breakdown,
        isExisting,
        message: isExisting
          ? "Existing campaign returned for supplied creationIdempotencyKey."
          : "Marketing campaign draft created successfully.",
      },
      isExisting ? 200 : 201
    );
  } catch (error: any) {
    console.error("Create campaign error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can create marketing campaigns", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to create campaign", "BAD_REQUEST", 400);
  }
}

