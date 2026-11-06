import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Service } from "@/lib/db/models/Service";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const serviceId = params?.id;
    const body = await req.json().catch(() => null);

    const service = await Service.findById(serviceId);
    if (!service) {
      return apiError("Service not found", "NOT_FOUND", 404);
    }

    if (typeof body.isActive === "boolean") {
      service.isActive = body.isActive;
    }
    if (typeof body.price === "number") {
      service.price = body.price;
    }
    if (typeof body.durationMinutes === "number") {
      service.durationMinutes = body.durationMinutes;
    }
    if (typeof body.name === "string") {
      service.name = body.name;
    }

    await service.save();

    return apiSuccess({
      id: service._id.toString(),
      isActive: service.isActive,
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

