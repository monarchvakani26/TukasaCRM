import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Service } from "@/lib/db/models/Service";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { z } from "zod";

export const dynamic = "force-dynamic";

const ServiceSchema = z.object({
  name: z.string().min(2, "Service name must be at least 2 characters").max(120),
  category: z.enum([
    "HAIRCUT",
    "HAIR_COLOR",
    "HAIR_SPA",
    "FACIAL_SKINCARE",
    "NAILS",
    "MAKEUP_BRIDAL",
    "MASSAGE_BODY",
    "WAXING_THREADING",
    "OTHER",
  ]),
  durationMinutes: z.number().min(5).max(480),
  bufferTimeMinutes: z.number().min(0).max(60).default(0),
  price: z.number().min(0),
  description: z.string().max(1000).optional(),
  isActive: z.boolean().default(true),
});

export async function GET() {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const services = await Service.find().sort({ category: 1, price: 1 }).lean();

    const formatted = services.map((s) => ({
      id: s._id.toString(),
      name: s.name,
      category: s.category,
      durationMinutes: s.durationMinutes,
      bufferTimeMinutes: s.bufferTimeMinutes || 0,
      price: s.price,
      description: s.description || "",
      isActive: s.isActive,
      createdAt: s.createdAt.toISOString(),
    }));

    return apiSuccess({
      services: formatted,
      count: formatted.length,
    });
  } catch (error: any) {
    console.error("Services fetch error:", error);
    if (error.message?.includes("FORBIDDEN")) {
      return apiError("Forbidden", "FORBIDDEN", 403);
    }
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to fetch services", "SERVER_ERROR", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const body = await req.json().catch(() => null);
    const parsed = ServiceSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "Invalid service details",
        "VALIDATION_ERROR",
        400,
        parsed.error.format()
      );
    }

    const newService = await Service.create(parsed.data);

    return apiSuccess(
      {
        id: newService._id.toString(),
        name: newService.name,
        message: "Service added successfully to catalog",
      },
      201
    );
  } catch (error: any) {
    console.error("Create service error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only owners can modify the service catalog", "FORBIDDEN", 403);
    }
    return apiError("Failed to create service", "SERVER_ERROR", 500);
  }
}

