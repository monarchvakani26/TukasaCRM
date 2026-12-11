import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Appointment } from "@/lib/db/models/Appointment";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { sendWhatsAppTemplateMessage } from "@/lib/whatsapp/client";
import { formatKolkataDateTime } from "@/lib/whatsapp/scheduler";
import { resolveAppointmentSummary } from "@/lib/appointments/helpers";
import { siteConfig } from "@/config/site";
import { z } from "zod";

export const dynamic = "force-dynamic";

const SendAppointmentWhatsAppSchema = z.object({
  action: z.enum(["CONFIRMATION", "REMINDER"]),
});

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const appointmentId = params.id;
    const body = await req.json().catch(() => null);
    const parsed = SendAppointmentWhatsAppSchema.safeParse(body);

    if (!parsed.success) {
      return apiError("Invalid action type", "VALIDATION_ERROR", 400);
    }

    const appointment = await Appointment.findById(appointmentId);
    if (!appointment) {
      return apiError("Appointment not found", "NOT_FOUND", 404);
    }

    const customer = await Customer.findById(appointment.customerId);
    if (!customer || !customer.phone) {
      return apiError(
        "Customer has no valid phone number for WhatsApp delivery",
        "PHONE_REQUIRED",
        400
      );
    }

    const service = await Service.findById(appointment.serviceId);
    const staff = appointment.staffId
      ? await Staff.findById(appointment.staffId)
      : null;

    const aptSummary = resolveAppointmentSummary({
      ...appointment.toObject(),
      serviceId: service || appointment.serviceId,
    });
    const { dateStr, timeStr } = formatKolkataDateTime(appointment.startAt);

    if (parsed.data.action === "CONFIRMATION") {
      const idempotencyKey = `manual_confirm_${appointment.bookingReference}_${Date.now()}`;
      const sendResult = await sendWhatsAppTemplateMessage({
        recipientPhone: customer.phone,
        templateName: "appointment_confirmation",
        customerId: customer._id.toString(),
        appointmentId: appointment._id.toString(),
        idempotencyKey,
        parameters: {
          customerName: customer.name || "Customer",
          serviceName: aptSummary.serviceName,
          date: dateStr,
          time: timeStr,
          staffName: staff?.name || "Tukasa Stylist",
          bookingReference: appointment.bookingReference,
        },
      });

      if (sendResult.success) {
        appointment.confirmationSentAt = new Date();
        await appointment.save();
        return apiSuccess({
          success: true,
          action: "CONFIRMATION",
          confirmationSentAt: appointment.confirmationSentAt.toISOString(),
          message: `Confirmation sent to +91 ${customer.phone}`,
        });
      } else {
        return apiError(
          sendResult.error || "Failed to deliver confirmation",
          "WHATSAPP_SEND_FAILED",
          502
        );
      }
    } else {
      const idempotencyKey = `manual_reminder_${appointment.bookingReference}_${Date.now()}`;
      const sendResult = await sendWhatsAppTemplateMessage({
        recipientPhone: customer.phone,
        templateName: "appointment_reminder",
        customerId: customer._id.toString(),
        appointmentId: appointment._id.toString(),
        idempotencyKey,
        parameters: {
          customerName: customer.name || "Customer",
          serviceName: aptSummary.serviceName,
          date: dateStr,
          time: timeStr,
          salonAddress: siteConfig.contact.address,
        },
      });

      if (sendResult.success) {
        appointment.reminderSentAt = new Date();
        await appointment.save();
        return apiSuccess({
          success: true,
          action: "REMINDER",
          reminderSentAt: appointment.reminderSentAt.toISOString(),
          message: `Reminder sent to +91 ${customer.phone}`,
        });
      } else {
        return apiError(
          sendResult.error || "Failed to deliver reminder",
          "WHATSAPP_SEND_FAILED",
          502
        );
      }
    }
  } catch (error: any) {
    console.error("Error sending appointment WhatsApp:", error);
    if (error.message?.includes("FORBIDDEN")) {
      return apiError("Forbidden", "FORBIDDEN", 403);
    }
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to send WhatsApp message", "SERVER_ERROR", 500);
  }
}

