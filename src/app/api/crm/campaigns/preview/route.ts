import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import {
  calculateAudienceBreakdown,
  resolveExtendedAudienceFilterQuery,
  validateAndSanitizeAudienceFilter,
} from "@/lib/segments/query-builder";

export const dynamic = "force-dynamic";

/**
 * POST /api/crm/campaigns/preview
 * Live audience preview with consent eligibility breakdown & sample eligible contacts.
 */
export async function POST(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const body = await req.json().catch(() => ({}));
    const rawFilter = body?.audienceFilter ?? body?.criteria ?? body ?? {};

    const sanitized = validateAndSanitizeAudienceFilter(rawFilter);
    const [breakdown, resolvedQuery] = await Promise.all([
      calculateAudienceBreakdown(sanitized),
      resolveExtendedAudienceFilterQuery(sanitized),
    ]);

    const now = new Date();
    const sampleEligible = await Customer.find({
      ...resolvedQuery,
      whatsappConsent: "CONSENTED",
      phone: /^\d{10}$/,
      status: { $nin: ["BLOCKED", "INACTIVE"] },
      $or: [
        { marketingCooldownUntil: { $exists: false } },
        { marketingCooldownUntil: null },
        { marketingCooldownUntil: { $lte: now } },
      ],
    })
      .select("name phone tags lastVisitAt whatsappConsent")
      .limit(10)
      .lean();

    return apiSuccess({
      sanitizedFilter: sanitized,
      breakdown,
      sampleRecipients: sampleEligible.map((c) => ({
        id: c._id.toString(),
        name: c.name,
        phone: c.phone,
        tags: c.tags || [],
        whatsappConsent: c.whatsappConsent,
      })),
    });
  } catch (error: any) {
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to preview campaign audience", "BAD_REQUEST", 400);
  }
}
