import { getWhatsAppConfig } from "@/config/whatsapp";
import { connectToDatabase } from "@/lib/db/mongodb";
import { WhatsAppMessageLog } from "@/lib/db/models/WhatsAppMessageLog";
import { Customer } from "@/lib/db/models/Customer";
import { normalizePhone } from "@/lib/utils";
import {
  ApprovedTemplateName,
  buildTemplatePayload,
} from "./templates";

/**
 * Normalizes an Indian phone number to WhatsApp E.164 format without '+'
 * Input: "9816012345" or "+91 98160-12345"
 * Output: "919816012345"
 */
export function formatWhatsAppRecipient(rawPhone: string): string {
  const normalized10 = normalizePhone(rawPhone);
  if (!/^\d{10}$/.test(normalized10)) {
    throw new Error(`Invalid 10-digit mobile number for WhatsApp: ${rawPhone}`);
  }
  return `91${normalized10}`;
}

export interface SendTemplateOptions {
  recipientPhone: string;
  templateName: ApprovedTemplateName;
  parameters: Record<string, any>;
  languageCode?: string;
  customerId?: string;
  appointmentId?: string;
  invoiceId?: string;
  idempotencyKey?: string;
  bypassConsentCheck?: boolean; // Only for explicit operational test messages
  messageCategory?: "TRANSACTIONAL" | "MARKETING";
}

export interface WhatsAppSendResult {
  success: boolean;
  messageId?: string;
  metaMessageId?: string;
  status: "SENT" | "FAILED" | "QUEUED";
  isSimulated: boolean;
  error?: string;
}

/**
 * Sends a WhatsApp template message with consent checking, idempotency, and full audit logging.
 */
export async function sendWhatsAppTemplateMessage(
  options: SendTemplateOptions
): Promise<WhatsAppSendResult> {
  await connectToDatabase();
  const config = getWhatsAppConfig();

  const formattedPhone = formatWhatsAppRecipient(options.recipientPhone);
  const normalized10 = normalizePhone(options.recipientPhone);

  // 1. Idempotency Check: Prevent duplicate sends for the same action
  if (options.idempotencyKey) {
    const existing = await WhatsAppMessageLog.findOne({
      idempotencyKey: options.idempotencyKey,
      status: { $in: ["SENT", "DELIVERED", "READ"] },
    });

    if (existing) {
      return {
        success: true,
        messageId: existing._id.toString(),
        metaMessageId: existing.metaMessageId,
        status: existing.status as any,
        isSimulated: config.isSimulationMode,
      };
    }
  }

  // 2. Resolve Customer and verify WhatsApp Consent
  let customerDoc: any = null;
  if (options.customerId) {
    customerDoc = await Customer.findById(options.customerId);
  } else if (normalized10) {
    customerDoc = await Customer.findOne({ phone: normalized10 });
  }

  const category = options.messageCategory || "TRANSACTIONAL";

  if (customerDoc && !options.bypassConsentCheck) {
    // Rule A: OPTED_OUT strictly blocks ALL messages under Tukasa policy
    if (customerDoc.whatsappConsent === "OPTED_OUT") {
      const blockedLog = await WhatsAppMessageLog.create({
        recipientPhone: formattedPhone,
        customerId: customerDoc._id,
        appointmentId: options.appointmentId,
        invoiceId: options.invoiceId,
        direction: "OUTBOUND",
        messageType: "TEMPLATE",
        templateName: options.templateName,
        templateLanguage: options.languageCode || "en",
        parameters: options.parameters,
        status: "FAILED",
        error: {
          code: "CONSENT_OPTED_OUT",
          message: "Customer has explicitly opted out of WhatsApp messaging",
        },
        idempotencyKey: options.idempotencyKey,
        failedAt: new Date(),
      });

      return {
        success: false,
        messageId: blockedLog._id.toString(),
        status: "FAILED",
        isSimulated: config.isSimulationMode,
        error: "Customer has opted out of WhatsApp communications",
      };
    }

    // Rule B: MARKETING messages strictly require explicit CONSENTED status (PENDING is blocked)
    if (category === "MARKETING" && customerDoc.whatsappConsent !== "CONSENTED") {
      const blockedLog = await WhatsAppMessageLog.create({
        recipientPhone: formattedPhone,
        customerId: customerDoc._id,
        direction: "OUTBOUND",
        messageType: "TEMPLATE",
        templateName: options.templateName,
        templateLanguage: options.languageCode || "en",
        parameters: options.parameters,
        status: "FAILED",
        error: {
          code: "MARKETING_CONSENT_REQUIRED",
          message: "Promotional messages require explicit customer consent (PENDING status is not eligible)",
        },
        idempotencyKey: options.idempotencyKey,
        failedAt: new Date(),
      });

      return {
        success: false,
        messageId: blockedLog._id.toString(),
        status: "FAILED",
        isSimulated: config.isSimulationMode,
        error: "Promotional messaging requires explicit opt-in consent",
      };
    }
  }

  // 3. Build Template Payload
  const templatePayload = buildTemplatePayload(
    options.templateName,
    options.parameters,
    options.languageCode || "en"
  );

  // 4. Concurrency-Safe Atomic Initial Log Reservation
  let messageLog: any;
  try {
    messageLog = await WhatsAppMessageLog.create({
      recipientPhone: formattedPhone,
      customerId: customerDoc?._id || options.customerId,
      appointmentId: options.appointmentId,
      invoiceId: options.invoiceId,
      direction: "OUTBOUND",
      messageType: "TEMPLATE",
      templateName: options.templateName,
      templateLanguage: options.languageCode || "en",
      parameters: options.parameters,
      status: "QUEUED",
      idempotencyKey: options.idempotencyKey,
    });
  } catch (err: any) {
    // Handle concurrent execution race: another thread created document with same idempotencyKey
    if (err.code === 11000 && options.idempotencyKey) {
      const existing = await WhatsAppMessageLog.findOne({
        idempotencyKey: options.idempotencyKey,
      });
      if (existing) {
        return {
          success: existing.status !== "FAILED",
          messageId: existing._id.toString(),
          metaMessageId: existing.metaMessageId,
          status: existing.status as any,
          isSimulated: config.isSimulationMode,
          error: existing.error?.message,
        };
      }
    }
    throw err;
  }

  // 5. Verification of Production Credentials vs Simulation Mode
  if (!config.isSimulationMode) {
    if (!config.token || !config.phoneNumberId) {
      messageLog.status = "FAILED";
      messageLog.failedAt = new Date();
      messageLog.error = {
        code: "WHATSAPP_CONFIG_ERROR",
        message:
          "Missing Meta WhatsApp credentials (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID) in live mode. Never silently simulate in production.",
      };
      await messageLog.save();

      return {
        success: false,
        messageId: messageLog._id.toString(),
        status: "FAILED",
        isSimulated: false,
        error: "Meta WhatsApp credentials are not configured in live environment",
      };
    }
  } else {
    // Explicit Simulation Mode Dispatch (Offline / Dev fallback)
    const simMetaId = `wamid.sim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    messageLog.metaMessageId = simMetaId;
    messageLog.status = "SENT";
    messageLog.sentAt = new Date();
    await messageLog.save();

    console.log(
      `[WhatsApp Simulation Mode] Template "${options.templateName}" dispatched to ${formattedPhone} (Meta ID: ${simMetaId})`
    );

    return {
      success: true,
      messageId: messageLog._id.toString(),
      metaMessageId: simMetaId,
      status: "SENT",
      isSimulated: true,
    };
  }

  // 6. Live Meta WhatsApp Cloud API Dispatch
  try {
    const metaEndpoint = `${config.graphBaseUrl}/${config.phoneNumberId}/messages`;

    const response = await fetch(metaEndpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: formattedPhone,
        type: "template",
        template: templatePayload,
      }),
    });

    const responseData = await response.json();

    if (!response.ok || responseData.error) {
      const errDetail = responseData.error || { message: "Unknown Meta API error" };
      messageLog.status = "FAILED";
      messageLog.failedAt = new Date();
      messageLog.error = {
        code: errDetail.code ? String(errDetail.code) : "META_API_ERROR",
        message: errDetail.message || "Failed to dispatch WhatsApp message",
        details: errDetail,
      };
      await messageLog.save();

      return {
        success: false,
        messageId: messageLog._id.toString(),
        status: "FAILED",
        isSimulated: false,
        error: errDetail.message,
      };
    }

    const metaMessageId = responseData.messages?.[0]?.id;
    messageLog.metaMessageId = metaMessageId;
    messageLog.status = "SENT";
    messageLog.sentAt = new Date();
    await messageLog.save();

    return {
      success: true,
      messageId: messageLog._id.toString(),
      metaMessageId,
      status: "SENT",
      isSimulated: false,
    };
  } catch (netErr: any) {
    messageLog.status = "FAILED";
    messageLog.failedAt = new Date();
    messageLog.error = {
      code: "NETWORK_ERROR",
      message: netErr.message || "Network error while connecting to Meta WhatsApp API",
    };
    await messageLog.save();

    return {
      success: false,
      messageId: messageLog._id.toString(),
      status: "FAILED",
      isSimulated: false,
      error: netErr.message,
    };
  }
}

/**
 * Retries a previously failed message safely.
 */
export async function retryWhatsAppMessage(logId: string): Promise<WhatsAppSendResult> {
  await connectToDatabase();
  const log = await WhatsAppMessageLog.findById(logId);

  if (!log) {
    throw new Error("Message log not found");
  }

  if (log.status === "SENT" || log.status === "DELIVERED" || log.status === "READ") {
    return {
      success: true,
      messageId: log._id.toString(),
      metaMessageId: log.metaMessageId,
      status: log.status as any,
      isSimulated: false,
    };
  }

  log.retryCount = (log.retryCount || 0) + 1;
  await log.save();

  if (log.messageType === "TEMPLATE" && log.templateName) {
    return sendWhatsAppTemplateMessage({
      recipientPhone: log.recipientPhone,
      templateName: log.templateName as ApprovedTemplateName,
      parameters: log.parameters || {},
      languageCode: log.templateLanguage || "en",
      customerId: log.customerId?.toString(),
      appointmentId: log.appointmentId?.toString(),
      invoiceId: log.invoiceId?.toString(),
      bypassConsentCheck: false,
    });
  }

  throw new Error("Cannot retry non-template messages without template body");
}

