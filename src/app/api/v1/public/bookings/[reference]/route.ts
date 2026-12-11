import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Appointment } from "@/lib/db/models/Appointment";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { siteConfig } from "@/config/site";
import { resolveAppointmentSummary } from "@/lib/appointments/helpers";
import {
  extractManageTokenFromRequest,
  verifyBookingManageToken,
} from "@/lib/booking/public-token";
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

export async function GET(
  req: NextRequest,
  { params }: { params: { reference: string } }
) {
  const corsHeaders = getCorsHeaders(req);
  const rl = await checkRateLimitAsync(req, 60, 60 * 1000, "pub_lookup");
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

  const providedToken = extractManageTokenFromRequest(req);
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
      .populate({ path: "serviceId", model: Service, select: "slug name durationMinutes bufferTimeMinutes price priceFrom category" })
      .populate({ path: "staffId", model: Staff, select: "name" })
      .populate({ path: "customerId", model: Customer, select: "name" })
      .lean();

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

    const staff = appointment.staffId as any;
    const customer = appointment.customerId as any;
    const summary = resolveAppointmentSummary(appointment);

    // Mask customer name to first name only to prevent PII leakage
    const firstName = customer?.name?.split(" ")[0] || "Guest";

    const cutoffMs = siteConfig.bookingRules.cancelCutoffMin * 60_000;
    const canChange =
      ["PENDING", "CONFIRMED"].includes(appointment.status) &&
      new Date(appointment.startAt).getTime() - Date.now() >= cutoffMs;

    const publicConfirmation = {
      bookingReference: appointment.bookingReference,
      status: appointment.status,
      date: appointment.date,
      startTime: appointment.startTime,
      endTime: appointment.endTime,
      durationMinutes: summary.durationMinutes,
      bufferTimeMinutes: summary.bufferTimeMinutes,
      totalAmount: summary.totalAmount,
      service: {
        id: summary.services[0]?.serviceId || "",
        slug: summary.services[0]?.slug || null,
        name: summary.serviceName,
        durationMinutes: summary.durationMinutes,
        price: summary.totalAmount,
      },
      services: summary.services.map((s) => ({
        id: s.serviceId,
        slug: s.slug || null,
        name: s.name,
        durationMinutes: s.durationMinutes,
        price: s.price,
        priceFrom: Boolean(s.priceFrom),
      })),
      addOns: summary.addOns.map((a) => ({
        id: a.serviceId || null,
        slug: a.slug || null,
        name: a.name,
        durationMinutes: a.durationMinutes,
        price: a.price,
      })),
      staffId: staff?._id ? staff._id.toString() : null,
      staffName: staff?.name || "Salon Specialist",
      customerFirstName: firstName,
      canChange,
      cancelCutoffMinutes: siteConfig.bookingRules.cancelCutoffMin,
      salonLocation: siteConfig.contact.address,
      contactPhone: siteConfig.contact.phone,
      contactEmail: siteConfig.contact.email,
      confirmationSentAt: appointment.confirmationSentAt
        ? new Date(appointment.confirmationSentAt).toISOString()
        : null,
      reminderSentAt: appointment.reminderSentAt
        ? new Date(appointment.reminderSentAt).toISOString()
        : null,
    };

    return apiSuccess(publicConfirmation, 200, responseHeaders);
  } catch (error: any) {
    console.error("Error retrieving booking confirmation:", error);
    return apiError(
      "Failed to retrieve booking confirmation",
      "SERVER_ERROR",
      500,
      undefined,
      responseHeaders
    );
  }
}
