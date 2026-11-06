import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Service } from "@/lib/db/models/Service";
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
  const rl = await checkRateLimitAsync(req, 100, 60 * 1000);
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

    const services = await Service.find({ isActive: true })
      .select("name category durationMinutes bufferTimeMinutes price description")
      .sort({ category: 1, price: 1 })
      .lean();

    // Map _id to id string for public API consumers
    const formattedServices = services.map((s) => ({
      id: s._id.toString(),
      name: s.name,
      category: s.category,
      durationMinutes: s.durationMinutes,
      bufferTimeMinutes: s.bufferTimeMinutes,
      price: s.price,
      description: s.description || "",
    }));

    return apiSuccess(
      {
        services: formattedServices,
        count: formattedServices.length,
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

