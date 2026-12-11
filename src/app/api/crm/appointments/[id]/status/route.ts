import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Appointment } from "@/lib/db/models/Appointment";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { sendWhatsAppTemplateMessage } from "@/lib/whatsapp/client";
import {
  cancelAppointmentReminders,
  scheduleAppointmentReminder,
  scheduleServiceFollowup,
  formatKolkataDateTime,
} from "@/lib/whatsapp/scheduler";
import { resolveAppointmentSummary } from "@/lib/appointments/helpers";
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

    // If cancelled, clear slot locks to free the time interval
    if (status === "CANCELLED" || status === "NO_SHOW") {
      appointment.slotLocks = [];
    }

    await appointment.save();

    // 1. If transitioned to COMPLETED, update customer's visit count and lifetime spend & schedule followup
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

      // Invalidate reminder & schedule post-service followup
      cancelAppointmentReminders(appointment._id).catch((e) =>
        console.error("Error cancelling reminders on complete:", e)
      );
      scheduleServiceFollowup(appointment._id, 2).catch((e) =>
        console.error("Error scheduling followup:", e)
      );
    }

    // 2. If transitioned to CANCELLED or NO_SHOW, cancel scheduled reminders
    if (
      (status === "CANCELLED" || status === "NO_SHOW") &&
      previousStatus !== "CANCELLED" &&
      previousStatus !== "NO_SHOW"
    ) {
      cancelAppointmentReminders(appointment._id).catch((e) =>
        console.error(`Error cancelling reminders on ${status}:`, e)
      );
    }

    // 3. If transitioned to CANCELLED, send cancellation notification
    if (status === "CANCELLED" && previousStatus !== "CANCELLED") {
      // Non-blocking cancellation template dispatch
      Promise.all([
        Customer.findById(appointment.customerId),
        Service.findById(appointment.serviceId),
      ])
        .then(([custDoc, serviceDoc]) => {
          if (!custDoc || !custDoc.phone) return;

          const { dateStr, timeStr } = formatKolkataDateTime(appointment.startAt);
          const aptSummary = resolveAppointmentSummary({
            ...appointment.toObject(),
            serviceId: serviceDoc || appointment.serviceId,
          });

          sendWhatsAppTemplateMessage({
            recipientPhone: custDoc.phone,
            templateName: "appointment_cancellation",
            customerId: custDoc._id.toString(),
            appointmentId: appointment._id.toString(),
            idempotencyKey: `cancel_${appointment.bookingReference}_${Date.now()}`,
            parameters: {
              customerName: custDoc.name || "Customer",
              serviceName: aptSummary.serviceName,
              date: dateStr,
              time: timeStr,
              bookingReference: appointment.bookingReference,
            },
          }).catch((e) =>
            console.error("Non-blocking cancellation WhatsApp error:", e)
          );
        })
        .catch((e) =>
          console.error("Error loading models for cancellation WhatsApp:", e)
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

