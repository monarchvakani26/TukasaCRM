import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Appointment, generateSlotLockTokens } from "@/lib/db/models/Appointment";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { sendWhatsAppTemplateMessage } from "@/lib/whatsapp/client";
import {
  rescheduleAppointmentReminder,
  formatKolkataDateTime,
} from "@/lib/whatsapp/scheduler";
import { resolveAppointmentSummary } from "@/lib/appointments/helpers";
import {
  minutesToTime,
  parseKolkataDateTime,
  timeToMinutes,
} from "@/lib/booking/kolkata-time";
import { z } from "zod";

export const dynamic = "force-dynamic";

const UpdateAppointmentSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD").optional(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).optional(),
  staffId: z.string().optional().nullable(),
  notes: z.string().max(1000).optional(),
});

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST", "STAFF"]);
    await connectToDatabase();

    const appointment = await Appointment.findById(params.id)
      .populate("customerId", "name phone email")
      .populate("serviceId", "name durationMinutes price")
      .populate("staffId", "name phone")
      .lean();

    if (!appointment) {
      return apiError("Appointment not found", "NOT_FOUND", 404);
    }

    return apiSuccess({ appointment });
  } catch (error: any) {
    console.error("Error fetching appointment:", error);
    if (error.message?.includes("FORBIDDEN")) {
      return apiError("Forbidden", "FORBIDDEN", 403);
    }
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to fetch appointment", "SERVER_ERROR", 500);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const appointmentId = params.id;
    const body = await req.json().catch(() => null);
    const parsed = UpdateAppointmentSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "Invalid update data",
        "VALIDATION_ERROR",
        400,
        parsed.error.format()
      );
    }

    const appointment = await Appointment.findById(appointmentId).populate({
      path: "serviceId",
      model: Service,
      select: "name durationMinutes bufferTimeMinutes price category",
    });
    if (!appointment) {
      return apiError("Appointment not found", "NOT_FOUND", 404);
    }

    if (["CANCELLED", "COMPLETED"].includes(appointment.status)) {
      return apiError(
        `Cannot reschedule or edit appointment in ${appointment.status} status`,
        "INVALID_STATE",
        400
      );
    }

    const updates = parsed.data;
    let isRescheduled = false;

    const newDate = updates.date || appointment.date;
    const newStartTime = updates.startTime || appointment.startTime;
    const newStaffId =
      updates.staffId !== undefined
        ? updates.staffId || undefined
        : appointment.staffId?.toString();

    if (updates.notes !== undefined) {
      appointment.notes = updates.notes;
    }

    const summary = resolveAppointmentSummary(appointment);

    // Check if slot or staff changed
    if (
      newDate !== appointment.date ||
      newStartTime !== appointment.startTime ||
      newStaffId !== (appointment.staffId?.toString() || undefined)
    ) {
      isRescheduled = true;

      const startMin = timeToMinutes(newStartTime);
      const endMin = startMin + summary.durationMinutes;
      const newEndTime = minutesToTime(endMin);
      const newOccupiedEndTime = minutesToTime(endMin + summary.bufferTimeMinutes);

      const newStartAt = parseKolkataDateTime(newDate, newStartTime);
      const newEndAt = parseKolkataDateTime(newDate, newEndTime);
      const newOccupiedEndAt = parseKolkataDateTime(newDate, newOccupiedEndTime);

      // Conflict check if staff assigned
      if (newStaffId) {
        const conflict = await Appointment.findOne({
          _id: { $ne: appointment._id },
          staffId: newStaffId,
          status: { $in: ["PENDING", "CONFIRMED", "IN_SERVICE"] },
          startAt: { $lt: newOccupiedEndAt },
          $or: [
            { occupiedEndAt: { $gt: newStartAt } },
            { occupiedEndAt: { $exists: false }, endAt: { $gt: newStartAt } },
          ],
        });

        if (conflict) {
          return apiError(
            "The selected stylist already has a conflicting appointment at this time.",
            "SLOT_CONFLICT",
            409
          );
        }
      }

      const newSlotLocks = newStaffId
        ? generateSlotLockTokens(newDate, newStaffId, newStartTime, newOccupiedEndTime)
        : [];

      appointment.date = newDate;
      appointment.startTime = newStartTime;
      appointment.endTime = newEndTime;
      appointment.startAt = newStartAt;
      appointment.endAt = newEndAt;
      appointment.occupiedEndAt = newOccupiedEndAt;
      appointment.staffId = newStaffId as any;
      appointment.slotLocks = newSlotLocks;
    }

    await appointment.save();

    // If rescheduled, update reminders and send WhatsApp notification
    if (isRescheduled) {
      rescheduleAppointmentReminder(appointment._id).catch((e) =>
        console.error("Error rescheduling reminder job:", e)
      );

      Customer.findById(appointment.customerId)
        .then((custDoc) => {
          if (!custDoc || !custDoc.phone) return;

          const { dateStr, timeStr } = formatKolkataDateTime(appointment.startAt);

          sendWhatsAppTemplateMessage({
            recipientPhone: custDoc.phone,
            templateName: "appointment_reschedule",
            customerId: custDoc._id.toString(),
            appointmentId: appointment._id.toString(),
            idempotencyKey: `reschedule_${appointment.bookingReference}_${appointment.startAt.getTime()}`,
            parameters: {
              customerName: custDoc.name || "Customer",
              serviceName: summary.serviceName,
              newDate: dateStr,
              newTime: timeStr,
              bookingReference: appointment.bookingReference,
            },
          }).catch((e) =>
            console.error("Non-blocking reschedule WhatsApp error:", e)
          );
        })
        .catch((e) => console.error("Error sending reschedule WhatsApp:", e));
    }

    return apiSuccess({
      appointment: {
        id: appointment._id.toString(),
        bookingReference: appointment.bookingReference,
        date: appointment.date,
        startTime: appointment.startTime,
        endTime: appointment.endTime,
        status: appointment.status,
      },
      message: isRescheduled
        ? "Appointment rescheduled and client notified via WhatsApp"
        : "Appointment updated successfully",
    });
  } catch (error: any) {
    console.error("Error updating appointment:", error);
    if (error.code === 11000) {
      return apiError(
        "A scheduling conflict occurred for the updated slot.",
        "SLOT_CONFLICT",
        409
      );
    }
    if (error.message?.includes("FORBIDDEN")) {
      return apiError("Forbidden", "FORBIDDEN", 403);
    }
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to update appointment", "SERVER_ERROR", 500);
  }
}

