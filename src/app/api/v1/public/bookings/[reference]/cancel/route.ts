import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Appointment } from "@/lib/db/models/Appointment";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { PublicCancelRequestSchema } from "@/types/api";
import { siteConfig } from "@/config/site";
import { resolveAppointmentSummary } from "@/lib/appointments/helpers";
import {
  extractManageTokenFromRequest,
  verifyBookingManageToken,
} from "@/lib/booking/public-token";
import { sendWhatsAppTemplateMessage } from "@/lib/whatsapp/client";
import {
  cancelAppointmentReminders,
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
  const rl = await checkRateLimitAsync(req, 20, 10 * 60 * 1000, "pub_cancel");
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

  const rawBody = await req.json().catch(() => ({}));
  const parsedBody = PublicCancelRequestSchema.safeParse(rawBody || {});
  const bodyToken = parsedBody.success ? parsedBody.data.token : undefined;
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

  const bookingReference = rawReference.trim().toUpperCase();

  try {
    await connectToDatabase();

    const appointment = await Appointment.findOne({ bookingReference })
      .select("+publicTokenHash")
      .populate({ path: "serviceId", model: Service, select: "name durationMinutes price" });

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

    // Idempotent cancellation: already cancelled returns clean success
    if (appointment.status === "CANCELLED") {
      return apiSuccess(
        {
          bookingReference: appointment.bookingReference,
          status: "CANCELLED",
          alreadyCancelled: true,
        },
        200,
        responseHeaders
      );
    }

    if (!["PENDING", "CONFIRMED"].includes(appointment.status)) {
      return apiError(
        `Cannot cancel appointment in ${appointment.status} status`,
        "INVALID_STATE",
        409,
        undefined,
        responseHeaders
      );
    }

    const cutoffMs = siteConfig.bookingRules.cancelCutoffMin * 60_000;
    if (new Date(appointment.startAt).getTime() - Date.now() < cutoffMs) {
      return apiError(
        `Appointments can only be cancelled online at least ${Math.round(siteConfig.bookingRules.cancelCutoffMin / 60)} hours before the scheduled time`,
        "CANCELLATION_WINDOW_CLOSED",
        409,
        undefined,
        responseHeaders
      );
    }

    appointment.status = "CANCELLED";
    appointment.slotLocks = [];
    await appointment.save();

    cancelAppointmentReminders(appointment._id).catch((e) =>
      console.error("Error cancelling reminders on public cancel:", e)
    );

    const summary = resolveAppointmentSummary(appointment);
    const { dateStr, timeStr } = formatKolkataDateTime(appointment.startAt);
    Customer.findById(appointment.customerId)
      .then((custDoc) => {
        if (!custDoc || !custDoc.phone) return;
        sendWhatsAppTemplateMessage({
          recipientPhone: custDoc.phone,
          templateName: "appointment_cancellation",
          customerId: custDoc._id.toString(),
          appointmentId: appointment._id.toString(),
          idempotencyKey: `cancel_${appointment.bookingReference}`,
          parameters: {
            customerName: custDoc.name || "Customer",
            serviceName: summary.serviceName,
            date: dateStr,
            time: timeStr,
            bookingReference: appointment.bookingReference,
          },
        }).catch((e) => console.error("Non-blocking cancel WhatsApp error:", e));
      })
      .catch((e) => console.error("Customer fetch error on cancel:", e));

    return apiSuccess(
      {
        bookingReference: appointment.bookingReference,
        status: appointment.status,
        alreadyCancelled: false,
      },
      200,
      responseHeaders
    );
  } catch (error: any) {
    console.error("Error cancelling public booking:", error);
    return apiError(
      "Failed to cancel booking",
      "SERVER_ERROR",
      500,
      undefined,
      responseHeaders
    );
  }
}
