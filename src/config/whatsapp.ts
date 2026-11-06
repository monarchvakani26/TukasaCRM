/**
 * Centralized Meta WhatsApp Cloud API Configuration
 * Official Meta Graph API v21.0
 */

export interface WhatsAppConfig {
  apiVersion: string;
  graphBaseUrl: string;
  token?: string;
  phoneNumberId?: string;
  businessAccountId?: string;
  appSecret?: string;
  webhookVerifyToken?: string;
  isSimulationMode: boolean;
  configurationError?: string | null;
}

export function getWhatsAppConfig(): WhatsAppConfig {
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const businessAccountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim();
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  const webhookVerifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim();

  const isProduction = process.env.NODE_ENV === "production";
  const explicitSimEnv = process.env.WHATSAPP_SIMULATION_MODE?.trim().toLowerCase();

  let isSimulationMode: boolean;
  if (explicitSimEnv === "true") {
    isSimulationMode = true;
  } else if (explicitSimEnv === "false") {
    isSimulationMode = false;
  } else {
    // Default: only simulate in local dev; production defaults to live Meta API
    isSimulationMode = !isProduction;
  }

  // Detect missing production credentials - NEVER silently simulate in production
  let configurationError: string | null = null;
  if (!isSimulationMode) {
    if (!token || !phoneNumberId) {
      configurationError =
        "Missing required Meta WhatsApp credentials (WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID) in live mode.";
    }
  }

  return {
    apiVersion: "v21.0",
    graphBaseUrl: "https://graph.facebook.com/v21.0",
    token,
    phoneNumberId,
    businessAccountId,
    appSecret,
    webhookVerifyToken,
    isSimulationMode,
    configurationError,
  };
}

/**
 * Returns safe diagnostic configuration for frontend/admin display.
 * NEVER exposes the raw access token or app secret.
 */
export function getSafeWhatsAppStatus() {
  const config = getWhatsAppConfig();

  return {
    isConfigured: Boolean(config.token && config.phoneNumberId),
    isSimulationMode: config.isSimulationMode,
    configurationError: config.configurationError || null,
    apiVersion: config.apiVersion,
    phoneNumberId: config.phoneNumberId
      ? `${config.phoneNumberId.slice(0, 4)}...${config.phoneNumberId.slice(-4)}`
      : null,
    businessAccountId: config.businessAccountId
      ? `${config.businessAccountId.slice(0, 4)}...${config.businessAccountId.slice(-4)}`
      : null,
    hasAppSecret: Boolean(config.appSecret),
    hasWebhookVerifyToken: Boolean(config.webhookVerifyToken),
    webhookEndpoint: "/api/webhooks/whatsapp",
  };
}
