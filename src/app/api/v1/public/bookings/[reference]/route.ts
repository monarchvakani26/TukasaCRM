import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Appointment } from "@/lib/db/models/Appointment";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { siteConfig } from "@/config/site";
import {
  apiSuccess,
  apiError,
  getCorsHeaders,
  handleOptions,
  checkRateLimitAsync,
} from "@/lib/api-response";

export async function OPTIONS(req: NextRequest) {
  return handleOptions(req);
}

export async function GET(
  req: NextRequest,
  { params }: { params: { reference: string } }
) {
  const corsHeaders = getCorsHeaders(req);
  const rl = await checkRateLimitAsync(req, 60, 60 * 1000);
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

  const bookingReference = rawReference.trim().toUpperCase();

  try {
    await connectToDatabase();

    const appointment = await Appointment.findOne({ bookingReference })
      .populate({ path: "serviceId", model: Service, select: "name durationMinutes price" })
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

    const service = appointment.serviceId as any;
    const staff = appointment.staffId as any;
    const customer = appointment.customerId as any;

    // Mask customer name to first name only to prevent privacy leak
    const firstName = customer?.name?.split(" ")[0] || "Guest";

    const publicConfirmation = {
      bookingReference: appointment.bookingReference,
      status: appointment.status,
      date: appointment.date,
      startTime: appointment.startTime,
      endTime: appointment.endTime,
      service: {
        name: service?.name || "Salon Treatment",
        durationMinutes: service?.durationMinutes || 45,
        price: service?.price || appointment.price,
      },
      staffName: staff?.name || "Salon Specialist",
      customerFirstName: firstName,
      salonLocation: siteConfig.contact.address,
      contactPhone: siteConfig.contact.phone,
      contactEmail: siteConfig.contact.email,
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

