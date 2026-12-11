import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Appointment, generateSlotLockTokens } from "@/lib/db/models/Appointment";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { PublicRescheduleRequestSchema } from "@/types/api";
import { siteConfig } from "@/config/site";
import { resolveAppointmentSummary } from "@/lib/appointments/helpers";
import {
  extractManageTokenFromRequest,
  verifyBookingManageToken,
} from "@/lib/booking/public-token";
import {
  BookingHttpError,
  validateSlotForBooking,
} from "@/lib/booking/scheduling";
import { sendWhatsAppTemplateMessage } from "@/lib/whatsapp/client";
import {
  rescheduleAppointmentReminder,
  formatKolkataDateTime,
} from "@/lib/whatsapp/scheduler";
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

export async function POST(
  req: NextRequest,
  { params }: { params: { reference: string } }
) {
  const corsHeaders = getCorsHeaders(req);
  const rl = await checkRateLimitAsync(req, 20, 10 * 60 * 1000, "pub_reschedule");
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

  const rawReference = params?.reference;
  if (!rawReference || typeof rawReference !== "string") {
    return apiError(
      "Booking reference is required",
      "INVALID_REFERENCE",
      400,
      undefined,
      responseHeaders
    );
  }

  const rawBody = await req.json().catch(() => null);
  if (!rawBody) {
    return apiError("Invalid JSON request body", "BAD_REQUEST", 400, undefined, responseHeaders);
  }

  const parsedBody = PublicRescheduleRequestSchema.safeParse(rawBody);
  const bodyToken = parsedBody.success ? parsedBody.data.token : rawBody?.token;
  const providedToken = extractManageTokenFromRequest(req, bodyToken);

  if (!providedToken) {
    return apiError(
      "Booking management token is required",
      "UNAUTHORIZED",
      401,
      undefined,
      responseHeaders
    );
  }

  if (!parsedBody.success) {
    return apiError(
      "Invalid reschedule parameters",
      "VALIDATION_ERROR",
      422,
      parsedBody.error.format(),
      responseHeaders
    );
  }

  const { date, startTime, staffId } = parsedBody.data;
  const bookingReference = rawReference.trim().toUpperCase();

  try {
    await connectToDatabase();

    const appointment = await Appointment.findOne({ bookingReference })
      .select("+publicTokenHash")
      .populate({ path: "serviceId", model: Service, select: "name durationMinutes bufferTimeMinutes price" });

    if (!appointment) {
      return apiError(
        "No appointment found with the provided booking reference",
        "BOOKING_NOT_FOUND",
        404,
        undefined,
        responseHeaders
      );
    }

    if (!verifyBookingManageToken(providedToken, (appointment as any).publicTokenHash)) {
      return apiError(
        "Invalid or expired booking management token",
        "INVALID_BOOKING_TOKEN",
        403,
        undefined,
        responseHeaders
      );
    }

    if (!["PENDING", "CONFIRMED"].includes(appointment.status)) {
      return apiError(
        `Cannot reschedule appointment in ${appointment.status} status`,
        "INVALID_STATE",
        409,
        undefined,
        responseHeaders
      );
    }

    const cutoffMs = siteConfig.bookingRules.cancelCutoffMin * 60_000;
    if (new Date(appointment.startAt).getTime() - Date.now() < cutoffMs) {
      return apiError(
        `Appointments can only be rescheduled online at least ${Math.round(siteConfig.bookingRules.cancelCutoffMin / 60)} hours before the scheduled time`,
        "RESCHEDULE_WINDOW_CLOSED",
        409,
        undefined,
        responseHeaders
      );
    }

    // Idempotent retry: already on this exact slot
    if (
      appointment.date === date &&
      appointment.startTime === startTime &&
      (!staffId || appointment.staffId?.toString() === staffId)
    ) {
      return apiSuccess(
        {
          bookingReference: appointment.bookingReference,
          status: appointment.status,
          date: appointment.date,
          startTime: appointment.startTime,
          endTime: appointment.endTime,
          alreadyScheduled: true,
        },
        200,
        responseHeaders
      );
    }

    const summary = resolveAppointmentSummary(appointment);
    const serviceObjectIds = (appointment.services && appointment.services.length > 0
      ? appointment.services.map((s) => s.serviceId)
      : [appointment.serviceId]
    ).filter(Boolean);

    const requestedStaffId = staffId || appointment.staffId?.toString() || undefined;
    const slotValidation = await validateSlotForBooking({
      date,
      startTime,
      serviceObjectIds,
      serviceDurationMinutes: summary.durationMinutes,
      bufferTimeMinutes: summary.bufferTimeMinutes || siteConfig.bookingRules.bufferMin,
      staffId: requestedStaffId,
      excludeAppointmentId: appointment._id,
      enforceMinNotice: true,
    });

    let updated = false;
    let assignedStaffName = "Salon Specialist";

    for (const candidate of slotValidation.candidates) {
      const newSlotLocks = generateSlotLockTokens(
        date,
        candidate.resourceKey,
        startTime,
        slotValidation.occupiedEndTime
      );

      appointment.date = date;
      appointment.startTime = startTime;
      appointment.endTime = slotValidation.endTime;
      appointment.startAt = slotValidation.startAt;
      appointment.endAt = slotValidation.endAt;
      appointment.occupiedEndAt = slotValidation.occupiedEndAt;
      appointment.staffId = candidate.staffId ? (candidate.staffId as any) : undefined;
      appointment.slotLocks = newSlotLocks;

      try {
        await appointment.save();
        assignedStaffName = candidate.staffName;
        updated = true;
        break;
      } catch (err: any) {
        if (err?.code === 11000) {
          continue;
        }
        throw err;
      }
    }

    if (!updated) {
      return apiError(
        "The requested reschedule slot was just booked by another client. Please choose another time.",
        "SLOT_ALREADY_BOOKED",
        409,
        undefined,
        responseHeaders
      );
    }

    rescheduleAppointmentReminder(appointment._id).catch((e) =>
      console.error("Error rescheduling reminder on public reschedule:", e)
    );

    const { dateStr, timeStr } = formatKolkataDateTime(appointment.startAt);
    Customer.findById(appointment.customerId)
      .then((custDoc) => {
        if (!custDoc || !custDoc.phone) return;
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
        }).catch((e) => console.error("Non-blocking reschedule WhatsApp error:", e));
      })
      .catch((e) => console.error("Customer fetch error on reschedule:", e));

    return apiSuccess(
      {
        bookingReference: appointment.bookingReference,
        status: appointment.status,
        date: appointment.date,
        startTime: appointment.startTime,
        endTime: appointment.endTime,
        staffName: assignedStaffName,
        alreadyScheduled: false,
      },
      200,
      responseHeaders
    );
  } catch (error: any) {
    if (error instanceof BookingHttpError) {
      return apiError(
        error.message,
        error.code,
        error.status,
        error.details,
        responseHeaders
      );
    }
    console.error("Error rescheduling public booking:", error);
    return apiError(
      "Failed to reschedule booking",
      "SERVER_ERROR",
      500,
      undefined,
      responseHeaders
    );
  }
}
