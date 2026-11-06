import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Appointment } from "@/lib/db/models/Appointment";
import { Customer } from "@/lib/db/models/Customer";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { z } from "zod";

const UpdateStatusSchema = z.object({
  status: z.enum([
    "PENDING",
    "CONFIRMED",
    "IN_SERVICE",
    "COMPLETED",
    "CANCELLED",
    "NO_SHOW",
  ]),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST", "STAFF"]);
    await connectToDatabase();

    const appointmentId = params?.id;
    if (!appointmentId) {
      return apiError("Appointment ID is required", "BAD_REQUEST", 400);
    }

    const body = await req.json().catch(() => null);
    const parsed = UpdateStatusSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        "Invalid status value provided",
        "VALIDATION_ERROR",
        400,
        parsed.error.format()
      );
    }

    const { status } = parsed.data;

    const appointment = await Appointment.findById(appointmentId);
    if (!appointment) {
      return apiError("Appointment not found", "NOT_FOUND", 404);
    }

    const previousStatus = appointment.status;
    appointment.status = status;
    await appointment.save();

    // If transitioned to COMPLETED, update customer's visit count and lifetime spend
    if (status === "COMPLETED" && previousStatus !== "COMPLETED") {
      await Customer.updateOne(
        { _id: appointment.customerId },
        {
          $inc: {
            totalVisits: 1,
            totalSpend: appointment.price || 0,
          },
          $set: {
            lastVisitAt: new Date(),
          },
        }
      );
    }

    return apiSuccess({
      id: appointment._id.toString(),
      status: appointment.status,
      message: `Appointment status updated to ${status}`,
    });
  } catch (error: any) {
    console.error("Error updating appointment status:", error);
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Authentication required", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to update status", "SERVER_ERROR", 500);
  }
}

