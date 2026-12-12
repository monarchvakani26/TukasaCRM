/**
 * Centralized Feature & Fail-Closed Simulation Configuration
 * Guarantees no real WhatsApp messages, OTPs, emails, or campaigns leave simulation mode
 * unless explicitly configured and authorized.
 */

export type WhatsAppRuntimeMode = "simulation" | "live";

const parseBool = (val: string | undefined, defaultValue: boolean): boolean => {
  if (val === undefined) return defaultValue;
  const normalized = val.trim().toLowerCase();
  if (["true", "1", "yes", "on"].includes(normalized)) return true;
  if (["false", "0", "no", "off"].includes(normalized)) return false;
  return defaultValue;
};

export interface FeatureConfig {
  contactImportEnabled: boolean;
  membershipModuleEnabled: boolean;
  membershipOtpMode: WhatsAppRuntimeMode;
  whatsappMode: WhatsAppRuntimeMode;
  whatsappCampaignsEnabled: boolean;
  whatsappRealSending: boolean;
  isSimulationMode: boolean;
  demoOtpInspectorAllowed: boolean;
}

export function getFeatureConfig(): FeatureConfig {
  const contactImportEnabled = parseBool(process.env.CONTACT_IMPORT_ENABLED, true);
  const membershipModuleEnabled = parseBool(process.env.MEMBERSHIP_MODULE_ENABLED, true);
  const whatsappCampaignsEnabled = parseBool(process.env.WHATSAPP_CAMPAIGNS_ENABLED, true);

  const rawOtpMode = process.env.MEMBERSHIP_OTP_MODE?.trim().toLowerCase();
  const membershipOtpMode: WhatsAppRuntimeMode =
    rawOtpMode === "live" ? "live" : "simulation";

  const rawWaMode = process.env.WHATSAPP_MODE?.trim().toLowerCase();
  const rawLegacySim = process.env.WHATSAPP_SIMULATION_MODE?.trim().toLowerCase();
  const rawRealSending = parseBool(process.env.WHATSAPP_REAL_SENDING, false);

  // Fail closed: if either WHATSAPP_MODE is simulation, or WHATSAPP_SIMULATION_MODE is true,
  // or WHATSAPP_REAL_SENDING is not explicitly true, stay strictly in simulation mode.
  const explicitSimulation =
    rawWaMode === "simulation" ||
    rawLegacySim === "true" ||
    !rawRealSending ||
    (rawWaMode === undefined && rawLegacySim === undefined);

  const whatsappMode: WhatsAppRuntimeMode = explicitSimulation ? "simulation" : "live";
  const whatsappRealSending =
    !explicitSimulation && rawRealSending && rawWaMode === "live" && rawLegacySim === "false";

  const isSimulationMode = whatsappMode !== "live" || !whatsappRealSending;

  // Demo OTP preview is NEVER exposed in production unless explicitly enabled for a demo environment
  const demoOtpInspectorAllowed =
    membershipOtpMode === "simulation" &&
    !whatsappRealSending &&
    (process.env.NODE_ENV !== "production" ||
      parseBool(process.env.DEMO_OTP_INSPECTOR_ENABLED, false));

  return {
    contactImportEnabled,
    membershipModuleEnabled,
    membershipOtpMode,
    whatsappMode,
    whatsappCampaignsEnabled,
    whatsappRealSending,
    isSimulationMode,
    demoOtpInspectorAllowed,
  };
}

/**
 * Strict fail-closed gate for external WhatsApp HTTP dispatch.
 */
export function isRealWhatsAppSendingAllowed(): boolean {
  const features = getFeatureConfig();
  const hasToken = Boolean(process.env.WHATSAPP_TOKEN?.trim());
  const hasPhoneId = Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID?.trim());
  return (
    !features.isSimulationMode &&
    features.whatsappMode === "live" &&
    features.whatsappRealSending &&
    hasToken &&
    hasPhoneId
  );
}
