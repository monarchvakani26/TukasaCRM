import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { SavedAudienceSegment } from "@/lib/db/models/SavedAudienceSegment";
import {
  validateAndSanitizeAudienceFilter,
  calculateAudienceBreakdown,
} from "@/lib/segments/query-builder";

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const segment = await SavedAudienceSegment.findById(params.id).populate("createdBy", "name email");
    if (!segment) {
      return apiError("Audience segment not found", "NOT_FOUND", 404);
    }

    // Refresh live audience breakdown
    const breakdown = await calculateAudienceBreakdown(segment.criteria);
    segment.cachedTotalCount = breakdown.totalMatching;
    segment.cachedEligibleCount = breakdown.eligibleConsented;
    segment.lastCalculatedAt = new Date();
    await segment.save();

    return apiSuccess({
      segment,
      breakdown,
    });
  } catch (error: any) {
    console.error("Get saved segment error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can access audience segments", "FORBIDDEN", 403);
    }
    return apiError("Failed to fetch audience segment", "SERVER_ERROR", 500);
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const segment = await SavedAudienceSegment.findById(params.id);
    if (!segment) {
      return apiError("Audience segment not found", "NOT_FOUND", 404);
    }

    const body = await req.json().catch(() => ({}));

    if (body.name && typeof body.name === "string" && body.name.trim() !== segment.name) {
      const existing = await SavedAudienceSegment.findOne({
        name: body.name.trim(),
        _id: { $ne: segment._id },
      });
      if (existing) {
        return apiError("Another segment with this name already exists", "DUPLICATE_SEGMENT_NAME", 409);
      }
      segment.name = body.name.trim();
    }

    if (body.description !== undefined) {
      segment.description = typeof body.description === "string" ? body.description.trim() : undefined;
    }

    if (body.criteria && typeof body.criteria === "object") {
      let sanitized;
      try {
        sanitized = validateAndSanitizeAudienceFilter(body.criteria);
      } catch (valErr: any) {
        return apiError(valErr.message, "VALIDATION_ERROR", 400);
      }
      segment.criteria = {
        ...sanitized,
        consentStatus: "CONSENTED",
      };
    }

    // Recalculate cached counts
    const breakdown = await calculateAudienceBreakdown(segment.criteria);
    segment.cachedTotalCount = breakdown.totalMatching;
    segment.cachedEligibleCount = breakdown.eligibleConsented;
    segment.lastCalculatedAt = new Date();
    await segment.save();

    return apiSuccess({
      segment,
      breakdown,
      message: "Audience segment successfully updated",
    });
  } catch (error: any) {
    console.error("Update saved segment error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can update audience segments", "FORBIDDEN", 403);
    }
    return apiError("Failed to update audience segment", "SERVER_ERROR", 500);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const segment = await SavedAudienceSegment.findById(params.id);
    if (!segment) {
      return apiError("Audience segment not found", "NOT_FOUND", 404);
    }

    await SavedAudienceSegment.deleteOne({ _id: segment._id });

    return apiSuccess({
      deletedId: segment._id.toString(),
      message: `Audience segment '${segment.name}' successfully deleted`,
    });
  } catch (error: any) {
    console.error("Delete saved segment error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can delete audience segments", "FORBIDDEN", 403);
    }
    return apiError("Failed to delete audience segment", "SERVER_ERROR", 500);
  }
}

