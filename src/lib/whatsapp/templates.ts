/**
 * Pre-approved WhatsApp Business Message Templates for Tukasa Salon
 * Meta Cloud API v21.0 format
 */

export interface TemplateParameter {
  type: "text" | "currency" | "date_time";
  text?: string;
  currency?: {
    fallback_value: string;
    code: string;
    amount_1000: number;
  };
  date_time?: {
    fallback_value: string;
  };
}

export interface TemplateComponent {
  type: "header" | "body" | "button";
  sub_type?: "url" | "quick_reply";
  index?: number;
  parameters: TemplateParameter[];
}

export interface WhatsAppTemplatePayload {
  name: string;
  language: {
    code: string;
  };
  components: TemplateComponent[];
}

export type ApprovedTemplateName =
  | "appointment_confirmation"
  | "appointment_reminder"
  | "invoice_receipt"
  | "service_followup"
  | "appointment_cancellation"
  | "appointment_reschedule";

export interface AppointmentConfirmationParams {
  customerName: string;
  serviceName: string;
  date: string;
  time: string;
  staffName: string;
  bookingReference: string;
}

export interface AppointmentReminderParams {
  customerName: string;
  serviceName: string;
  date: string;
  time: string;
  salonAddress?: string;
}

export interface InvoiceReceiptParams {
  customerName: string;
  invoiceNumber: string;
  totalAmount: number;
  paymentMode: string;
  balanceAmount?: number;
  receiptUrl?: string;
}

export interface ServiceFollowupParams {
  customerName: string;
  serviceName: string;
}

export interface AppointmentCancellationParams {
  customerName: string;
  serviceName: string;
  date: string;
  time: string;
  bookingReference: string;
}

export interface AppointmentRescheduleParams {
  customerName: string;
  serviceName: string;
  newDate: string;
  newTime: string;
  bookingReference: string;
}

/**
 * Builds Meta Cloud API JSON payload for approved template names
 */
export function buildTemplatePayload(
  templateName: ApprovedTemplateName,
  params: Record<string, any>,
  languageCode = "en"
): WhatsAppTemplatePayload {
  switch (templateName) {
    case "appointment_confirmation": {
      const p = params as AppointmentConfirmationParams;
      return {
        name: "appointment_confirmation",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Customer" },
              { type: "text", text: p.serviceName || "Salon Treatment" },
              { type: "text", text: p.date || "Scheduled Date" },
              { type: "text", text: p.time || "Scheduled Time" },
              { type: "text", text: p.staffName || "Tukasa Stylist" },
              { type: "text", text: p.bookingReference || "TK-REF" },
            ],
          },
        ],
      };
    }

    case "appointment_reminder": {
      const p = params as AppointmentReminderParams;
      return {
        name: "appointment_reminder",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Customer" },
              { type: "text", text: p.serviceName || "Salon Treatment" },
              { type: "text", text: p.date || "Tomorrow" },
              { type: "text", text: p.time || "Scheduled Time" },
              {
                type: "text",
                text: p.salonAddress || "Tukasa Salon, Solan, Himachal Pradesh",
              },
            ],
          },
        ],
      };
    }

    case "invoice_receipt": {
      const p = params as InvoiceReceiptParams;
      return {
        name: "invoice_receipt",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Customer" },
              { type: "text", text: p.invoiceNumber || "INV-0000" },
              { type: "text", text: `₹${p.totalAmount.toLocaleString("en-IN")}` },
              { type: "text", text: p.paymentMode || "UPI" },
              {
                type: "text",
                text: p.balanceAmount && p.balanceAmount > 0
                  ? `Pending Balance: ₹${p.balanceAmount.toLocaleString("en-IN")}`
                  : "Paid in Full",
              },
            ],
          },
        ],
      };
    }

    case "service_followup": {
      const p = params as ServiceFollowupParams;
      return {
        name: "service_followup",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Customer" },
              { type: "text", text: p.serviceName || "Treatment" },
            ],
          },
        ],
      };
    }

    case "appointment_cancellation": {
      const p = params as AppointmentCancellationParams;
      return {
        name: "appointment_cancellation",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Customer" },
              { type: "text", text: p.serviceName || "Treatment" },
              { type: "text", text: p.date || "Date" },
              { type: "text", text: p.time || "Time" },
              { type: "text", text: p.bookingReference || "TK-REF" },
            ],
          },
        ],
      };
    }

    case "appointment_reschedule": {
      const p = params as AppointmentRescheduleParams;
      return {
        name: "appointment_reschedule",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Customer" },
              { type: "text", text: p.serviceName || "Treatment" },
              { type: "text", text: p.newDate || "New Date" },
              { type: "text", text: p.newTime || "New Time" },
              { type: "text", text: p.bookingReference || "TK-REF" },
            ],
          },
        ],
      };
    }

    default:
      throw new Error(`Unsupported template name: ${templateName}`);
  }
}

