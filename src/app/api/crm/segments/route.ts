import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { SavedAudienceSegment } from "@/lib/db/models/SavedAudienceSegment";
import {
  validateAndSanitizeAudienceFilter,
  calculateAudienceBreakdown,
} from "@/lib/segments/query-builder";
import { z } from "zod";

const CreateSegmentSchema = z.object({
  name: z.string().trim().min(2, "Segment name must be at least 2 characters").max(100),
  description: z.string().trim().max(300).optional(),
  criteria: z.record(z.any()),
});

export async function GET() {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const segments = await SavedAudienceSegment.find()
      .populate("createdBy", "name email")
      .sort({ createdAt: -1 });

    return apiSuccess({
      segments,
      count: segments.length,
    });
  } catch (error: any) {
    console.error("List saved segments error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can access audience segments", "FORBIDDEN", 403);
    }
    return apiError("Failed to fetch audience segments", "SERVER_ERROR", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const authUser = await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const body = await req.json().catch(() => null);
    const parsed = CreateSegmentSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "Invalid segment information",
        "VALIDATION_ERROR",
        400,
        parsed.error.format()
      );
    }

    const { name, description, criteria: rawCriteria } = parsed.data;

    // Check unique name
    const existing = await SavedAudienceSegment.findOne({ name });
    if (existing) {
      return apiError(
        `An audience segment with name '${name}' already exists. Please choose a unique name.`,
        "DUPLICATE_SEGMENT_NAME",
        409
      );
    }

    let sanitizedCriteria;
    try {
      sanitizedCriteria = validateAndSanitizeAudienceFilter(rawCriteria);
    } catch (valErr: any) {
      return apiError(valErr.message, "VALIDATION_ERROR", 400);
    }

    // Compute initial cached counts
    const breakdown = await calculateAudienceBreakdown(sanitizedCriteria);

    const segment = await SavedAudienceSegment.create({
      name,
      description: description || undefined,
      criteria: {
        ...sanitizedCriteria,
        consentStatus: "CONSENTED", // Reaffirm strict consent rule
      },
      cachedTotalCount: breakdown.totalMatching,
      cachedEligibleCount: breakdown.eligibleConsented,
      lastCalculatedAt: new Date(),
      createdBy: (authUser as any).id || (authUser as any).userId,
    });

    return apiSuccess(
      {
        segment,
        breakdown,
        message: `Audience segment '${segment.name}' successfully created with ${breakdown.eligibleConsented} eligible consented contacts.`,
      },
      201
    );
  } catch (error: any) {
    console.error("Create saved segment error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can create audience segments", "FORBIDDEN", 403);
    }
    if (error.code === 11000) {
      return apiError("Segment name must be unique", "DUPLICATE_SEGMENT_NAME", 409);
    }
    return apiError("Failed to create audience segment", "SERVER_ERROR", 500);
  }
}

