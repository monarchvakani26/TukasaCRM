import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { sendWhatsAppTemplateMessage } from "@/lib/whatsapp/client";
import { apiSuccess, apiError, checkRateLimitAsync } from "@/lib/api-response";
import { siteConfig } from "@/config/site";
import { z } from "zod";

export const dynamic = "force-dynamic";

const SendTestSchema = z.object({
  recipientPhone: z
    .string()
    .min(10, "Phone number must be at least 10 digits")
    .max(15, "Phone number too long"),
  templateName: z.enum([
    "appointment_confirmation",
    "appointment_reminder",
    "invoice_receipt",
    "service_followup",
    "appointment_cancellation",
    "appointment_reschedule",
  ]),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser(["OWNER", "RECEPTIONIST"]);

    // Rate limit: 10 test messages per minute per user/IP
    const rl = await checkRateLimitAsync(req, 10, 60 * 1000);
    if (!rl.isAllowed) {
      return apiError(
        "WhatsApp test message limit reached (10/min). Please wait a moment.",
        "RATE_LIMIT_EXCEEDED",
        429,
        undefined,
        rl.headers
      );
    }

    const body = await req.json();
    const parsed = SendTestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        parsed.error.errors[0]?.message || "Invalid input",
        "VALIDATION_ERROR",
        400
      );
    }

    const { recipientPhone, templateName } = parsed.data;

    let sampleParams: Record<string, any> = {};
    if (templateName === "appointment_confirmation") {
      sampleParams = {
        customerName: "Valued Guest",
        serviceName: "Tukasa Hair Spa & Styling",
        date: new Date().toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        }),
        time: "11:30 AM",
        staffName: "Tukasa Master Stylist",
        bookingReference: `TK-${Math.floor(100000 + Math.random() * 900000)}`,
      };
    } else if (templateName === "appointment_reminder") {
      sampleParams = {
        customerName: "Valued Guest",
        serviceName: "Tukasa Radiant Facial",
        date: "Tomorrow",
        time: "02:00 PM",
        salonAddress: siteConfig.contact.address,
      };
    } else if (templateName === "invoice_receipt") {
      sampleParams = {
        customerName: "Valued Guest",
        invoiceNumber: "INV-SAMPLE-0001",
        totalAmount: 1850,
        paymentMode: "UPI",
        balanceAmount: 0,
      };
    } else if (templateName === "service_followup") {
      sampleParams = {
        customerName: "Valued Guest",
        serviceName: "Organic Hair Treatment",
      };
    } else if (templateName === "appointment_cancellation") {
      sampleParams = {
        customerName: "Valued Guest",
        serviceName: "Tukasa Hair Spa & Styling",
        date: "Today",
        time: "11:30 AM",
        bookingReference: "TK-SAMPLE-123",
      };
    } else if (templateName === "appointment_reschedule") {
      sampleParams = {
        customerName: "Valued Guest",
        serviceName: "Tukasa Hair Spa & Styling",
        newDate: "Tomorrow",
        newTime: "03:00 PM",
        bookingReference: "TK-SAMPLE-123",
      };
    }

    const result = await sendWhatsAppTemplateMessage({
      recipientPhone,
      templateName,
      parameters: sampleParams,
      languageCode: "en",
      bypassConsentCheck: true, // Safe test message to specified number
      idempotencyKey: `test_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    });

    return apiSuccess({
      ...result,
      sender: user.name || user.email,
      message: result.isSimulated
        ? "Test message successfully dispatched in SIMULATION mode (Offline dev environment)."
        : "Test message successfully sent via Meta Cloud API.",
    });
  } catch (error: any) {
    console.error("WhatsApp test send error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to send test messages", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to send test message", "SERVER_ERROR", 500);
  }
}

