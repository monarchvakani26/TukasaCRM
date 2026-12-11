import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Service } from "@/lib/db/models/Service";
import { siteConfig } from "@/config/site";
import {
  apiSuccess,
  apiError,
  getCorsHeaders,
  handleOptions,
  checkRateLimitAsync,
} from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function OPTIONS(req: NextRequest) {
  return handleOptions(req);
}

export async function GET(req: NextRequest) {
  const corsHeaders = getCorsHeaders(req);

  // Rate limit: 100 requests per minute
  const rl = await checkRateLimitAsync(req, 100, 60 * 1000, "pub_services");
  const responseHeaders = { ...corsHeaders, ...rl.headers };

  if (!rl.isAllowed) {
    return apiError(
      "Too many requests. Please try again later.",
      "RATE_LIMIT_EXCEEDED",
      429,
      undefined,
      responseHeaders
    );
  }

  try {
    await connectToDatabase();

    const allItems = await Service.find({ isActive: true })
      .select(
        "slug name category websiteCategoryId group label durationMinutes bufferTimeMinutes price priceFrom signature description itemKind addOnCategoryIds"
      )
      .sort({ category: 1, price: 1, name: 1 })
      .lean();

    const slugToId: Record<string, string> = {};
    const formattedServices: any[] = [];
    const formattedAddOns: any[] = [];

    for (const s of allItems) {
      const id = s._id.toString();
      if (s.slug) {
        slugToId[s.slug] = id;
      }

      const item = {
        id,
        slug: s.slug || null,
        name: s.name,
        category: s.category,
        websiteCategoryId: s.websiteCategoryId || null,
        group: s.group || null,
        label: s.label || null,
        durationMinutes: s.durationMinutes,
        bufferTimeMinutes: s.bufferTimeMinutes || 0,
        price: s.price,
        priceFrom: Boolean(s.priceFrom),
        signature: Boolean(s.signature),
        description: s.description || "",
      };

      if (s.itemKind === "ADDON") {
        formattedAddOns.push({
          ...item,
          addOnCategoryIds: s.addOnCategoryIds || [],
        });
      } else {
        formattedServices.push(item);
      }
    }

    return apiSuccess(
      {
        services: formattedServices,
        addOns: formattedAddOns,
        count: formattedServices.length,
        slugToId,
        hours: siteConfig.salonHours,
        rules: siteConfig.bookingRules,
      },
      200,
      responseHeaders
    );
  } catch (error: any) {
    console.error("Error fetching public services:", error);
    return apiError(
      "Failed to load salon services",
      "SERVER_ERROR",
      500,
      undefined,
      responseHeaders
    );
  }
}

