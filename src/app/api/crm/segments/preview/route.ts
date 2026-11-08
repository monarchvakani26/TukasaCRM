import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import {
  validateAndSanitizeAudienceFilter,
  calculateAudienceBreakdown,
} from "@/lib/segments/query-builder";

export async function POST(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const body = await req.json().catch(() => ({}));
    const rawFilter = body.filter || body.criteria || body;

    let sanitizedFilter;
    try {
      sanitizedFilter = validateAndSanitizeAudienceFilter(rawFilter);
    } catch (valErr: any) {
      return apiError(valErr.message || "Invalid audience filter criteria", "VALIDATION_ERROR", 400);
    }

    const breakdown = await calculateAudienceBreakdown(sanitizedFilter);

    return apiSuccess({
      filter: sanitizedFilter,
      breakdown,
    });
  } catch (error: any) {
    console.error("Audience preview calculation error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can preview marketing audience segments", "FORBIDDEN", 403);
    }
    return apiError("Failed to calculate audience preview", "SERVER_ERROR", 500);
  }
}

