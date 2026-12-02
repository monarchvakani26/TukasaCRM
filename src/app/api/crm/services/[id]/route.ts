import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Service } from "@/lib/db/models/Service";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { z } from "zod";

const UpdateServiceSchema = z.object({
  name: z.string().trim().min(2, "Service name must be at least 2 characters").max(120).optional(),
  category: z
    .enum([
      "HAIRCUT",
      "HAIR_COLOR",
      "HAIR_SPA",
      "FACIAL_SKINCARE",
      "NAILS",
      "MAKEUP_BRIDAL",
      "MASSAGE_BODY",
      "WAXING_THREADING",
      "OTHER",
    ])
    .optional(),
  durationMinutes: z.number().min(5, "Duration must be at least 5 minutes").max(480).optional(),
  bufferTimeMinutes: z.number().min(0, "Buffer time cannot be negative").max(60).optional(),
  price: z.number().min(0, "Price cannot be negative").optional(),
  description: z.string().max(1000).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const serviceId = params?.id;
    if (!serviceId || !mongoose.Types.ObjectId.isValid(serviceId)) {
      return apiError("Invalid service ID", "INVALID_SERVICE_ID", 400);
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return apiError("Invalid request body", "BAD_REQUEST", 400);
    }

    const parsed = UpdateServiceSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "Invalid service details",
        "VALIDATION_ERROR",
        400,
        parsed.error.format()
      );
    }

    const service = await Service.findById(serviceId);
    if (!service) {
      return apiError("Service not found", "NOT_FOUND", 404);
    }

    const data = parsed.data;
    if (data.name !== undefined) service.name = data.name;
    if (data.category !== undefined) service.category = data.category;
    if (data.durationMinutes !== undefined) service.durationMinutes = data.durationMinutes;
    if (data.bufferTimeMinutes !== undefined) service.bufferTimeMinutes = data.bufferTimeMinutes;
    if (data.price !== undefined) service.price = data.price;
    if (data.description !== undefined) service.description = data.description.trim() || undefined;
    if (data.isActive !== undefined) service.isActive = data.isActive;

    await service.save();

    return apiSuccess({
      id: service._id.toString(),
      isActive: service.isActive,
      service: {
        id: service._id.toString(),
        name: service.name,
        category: service.category,
        durationMinutes: service.durationMinutes,
        bufferTimeMinutes: service.bufferTimeMinutes || 0,
        price: service.price,
        description: service.description || "",
        isActive: service.isActive,
      },
      message: "Service updated successfully",
    });
  } catch (error: any) {
    console.error("Update service error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only owners can modify services", "FORBIDDEN", 403);
    }
    return apiError("Failed to update service", "SERVER_ERROR", 500);
  }
}

