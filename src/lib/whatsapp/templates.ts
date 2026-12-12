import { siteConfig } from "@/config/site";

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
  | "appointment_reschedule"
  | "promotional_offer"
  | "seasonal_promotion"
  | "weekend_spa_special"
  | "reengagement_vip"
  | "birthday_greeting"
  | "service_reminder_retention"
  | "membership_otp";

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

export interface PromotionalOfferParams {
  customerName: string;
  offerTitle: string;
  discountText: string;
  validityDate: string;
  ctaText?: string;
}

export interface SeasonalPromotionParams {
  customerName: string;
  festivalName: string;
  treatmentName: string;
  discountText: string;
  validityDate: string;
}

export interface WeekendSpaSpecialParams {
  customerName: string;
  packageName: string;
  priceText: string;
  weekendDates: string;
}

export interface ReengagementVipParams {
  customerName: string;
  vipRewardText: string;
  expiryDate: string;
}

export interface BirthdayGreetingParams {
  customerName: string;
  specialGiftText: string;
  validMonth: string;
}

export interface ServiceReminderRetentionParams {
  customerName: string;
  serviceName: string;
  daysSinceVisit: number;
  offerText?: string;
}

export interface MembershipOtpParams {
  customerName: string;
  membershipNumber: string;
  otpMask: string; // Masked value e.g. "******" in message logs; never store plaintext OTP in logs
  expiryMinutes: number;
}

export interface TemplateDefinition {
  name: ApprovedTemplateName;
  category: "TRANSACTIONAL" | "MARKETING";
  requiredParams: string[];
  optionalParams: string[];
  description: string;
}

export const TEMPLATE_REGISTRY: Record<ApprovedTemplateName, TemplateDefinition> = {
  appointment_confirmation: {
    name: "appointment_confirmation",
    category: "TRANSACTIONAL",
    requiredParams: ["customerName", "serviceName", "date", "time", "staffName", "bookingReference"],
    optionalParams: [],
    description: "Instant booking confirmation sent after appointment scheduling",
  },
  appointment_reminder: {
    name: "appointment_reminder",
    category: "TRANSACTIONAL",
    requiredParams: ["customerName", "serviceName", "date", "time"],
    optionalParams: ["salonAddress"],
    description: "Scheduled 24h / 2h reminder before appointment start",
  },
  invoice_receipt: {
    name: "invoice_receipt",
    category: "TRANSACTIONAL",
    requiredParams: ["customerName", "invoiceNumber", "totalAmount", "paymentMode"],
    optionalParams: ["balanceAmount", "receiptUrl"],
    description: "Digital receipt sent after payment completion",
  },
  service_followup: {
    name: "service_followup",
    category: "TRANSACTIONAL",
    requiredParams: ["customerName", "serviceName"],
    optionalParams: [],
    description: "Feedback request sent 2 hours after service completion",
  },
  appointment_cancellation: {
    name: "appointment_cancellation",
    category: "TRANSACTIONAL",
    requiredParams: ["customerName", "serviceName", "date", "time", "bookingReference"],
    optionalParams: [],
    description: "Cancellation confirmation sent when appointment is cancelled",
  },
  appointment_reschedule: {
    name: "appointment_reschedule",
    category: "TRANSACTIONAL",
    requiredParams: ["customerName", "serviceName", "newDate", "newTime", "bookingReference"],
    optionalParams: [],
    description: "Notice sent when appointment date or time is modified",
  },
  promotional_offer: {
    name: "promotional_offer",
    category: "MARKETING",
    requiredParams: ["customerName", "offerTitle", "discountText", "validityDate"],
    optionalParams: ["ctaText"],
    description: "General promotional discount broadcast for consented clients",
  },
  seasonal_promotion: {
    name: "seasonal_promotion",
    category: "MARKETING",
    requiredParams: ["customerName", "festivalName", "treatmentName", "discountText", "validityDate"],
    optionalParams: [],
    description: "Festival or holiday themed campaign broadcast",
  },
  weekend_spa_special: {
    name: "weekend_spa_special",
    category: "MARKETING",
    requiredParams: ["customerName", "packageName", "priceText", "weekendDates"],
    optionalParams: [],
    description: "Weekend wellness and spa packages",
  },
  reengagement_vip: {
    name: "reengagement_vip",
    category: "MARKETING",
    requiredParams: ["customerName", "vipRewardText", "expiryDate"],
    optionalParams: [],
    description: "Win-back campaign targeting high-value inactive guests",
  },
  birthday_greeting: {
    name: "birthday_greeting",
    category: "MARKETING",
    requiredParams: ["customerName", "specialGiftText", "validMonth"],
    optionalParams: [],
    description: "Personalized birthday greeting with salon reward",
  },
  service_reminder_retention: {
    name: "service_reminder_retention",
    category: "MARKETING",
    requiredParams: ["customerName", "serviceName", "daysSinceVisit"],
    optionalParams: ["offerText"],
    description: "Automated 30/45/60-day service touchup reminder",
  },
  membership_otp: {
    name: "membership_otp",
    category: "TRANSACTIONAL",
    requiredParams: ["customerName", "membershipNumber", "otpMask", "expiryMinutes"],
    optionalParams: [],
    description: "One-time simulated WhatsApp verification code for membership discount redemption",
  },
};

/**
 * Validates whether a template name exists and has all required parameters.
 */
export function validateTemplateParameters(
  templateName: string,
  params: Record<string, any>
): { valid: boolean; errors: string[] } {
  const def = TEMPLATE_REGISTRY[templateName as ApprovedTemplateName];
  if (!def) {
    return {
      valid: false,
      errors: [`Template '${templateName}' does not exist in the approved template registry.`],
    };
  }

  const errors: string[] = [];
  for (const reqParam of def.requiredParams) {
    const val = params[reqParam];
    if (val === undefined || val === null || (typeof val === "string" && val.trim().length === 0)) {
      errors.push(`Missing required parameter '${reqParam}' for template '${templateName}'.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Checks whether a template is classified under the MARKETING category.
 */
export function isMarketingTemplate(templateName: string): boolean {
  const def = TEMPLATE_REGISTRY[templateName as ApprovedTemplateName];
  return def?.category === "MARKETING";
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
                text: p.salonAddress || siteConfig.contact.address,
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

    case "promotional_offer": {
      const p = params as PromotionalOfferParams;
      return {
        name: "promotional_offer",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Customer" },
              { type: "text", text: p.offerTitle || "Special Offer" },
              { type: "text", text: p.discountText || "Exclusive Savings" },
              { type: "text", text: p.validityDate || "Limited Time" },
            ],
          },
        ],
      };
    }

    case "seasonal_promotion": {
      const p = params as SeasonalPromotionParams;
      return {
        name: "seasonal_promotion",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Customer" },
              { type: "text", text: p.festivalName || "Festive Season" },
              { type: "text", text: p.treatmentName || "Signature Treatment" },
              { type: "text", text: p.discountText || "Special Discount" },
              { type: "text", text: p.validityDate || "This Month" },
            ],
          },
        ],
      };
    }

    case "weekend_spa_special": {
      const p = params as WeekendSpaSpecialParams;
      return {
        name: "weekend_spa_special",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Customer" },
              { type: "text", text: p.packageName || "Spa Rejuvenation" },
              { type: "text", text: p.priceText || "Special Package Price" },
              { type: "text", text: p.weekendDates || "This Weekend" },
            ],
          },
        ],
      };
    }

    case "reengagement_vip": {
      const p = params as ReengagementVipParams;
      return {
        name: "reengagement_vip",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Customer" },
              { type: "text", text: p.vipRewardText || "Exclusive VIP Treat" },
              { type: "text", text: p.expiryDate || "Within 14 Days" },
            ],
          },
        ],
      };
    }

    case "birthday_greeting": {
      const p = params as BirthdayGreetingParams;
      return {
        name: "birthday_greeting",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Customer" },
              { type: "text", text: p.specialGiftText || "Complimentary Pampering" },
              { type: "text", text: p.validMonth || "Your Birthday Month" },
            ],
          },
        ],
      };
    }

    case "service_reminder_retention": {
      const p = params as ServiceReminderRetentionParams;
      return {
        name: "service_reminder_retention",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Customer" },
              { type: "text", text: p.serviceName || "Salon Treatment" },
              { type: "text", text: `${p.daysSinceVisit || 30} days` },
              { type: "text", text: p.offerText || "Complimentary conditioning with your visit" },
            ],
          },
        ],
      };
    }

    case "membership_otp": {
      const p = params as MembershipOtpParams;
      return {
        name: "membership_otp",
        language: { code: languageCode },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: p.customerName || "Member" },
              { type: "text", text: p.membershipNumber || "TUK-MEM" },
              { type: "text", text: p.otpMask || "******" },
              { type: "text", text: `${p.expiryMinutes || 3} minutes` },
            ],
          },
        ],
      };
    }

    default:
      throw new Error(`Unsupported template name: ${templateName}`);
  }
}

