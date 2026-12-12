import { getWhatsAppConfig, WhatsAppConfig } from "@/config/whatsapp";
import { isRealWhatsAppSendingAllowed } from "@/config/features";
import { WhatsAppTemplatePayload } from "./templates";

export interface ProviderDispatchInput {
  to: string;
  templateName: string;
  templatePayload: WhatsAppTemplatePayload;
}

export interface ProviderDispatchResult {
  ok: boolean;
  isSimulated: boolean;
  metaMessageId?: string;
  errorCode?: string;
  errorMessage?: string;
  errorDetails?: Record<string, any>;
}

export interface IWhatsAppProvider {
  readonly mode: "SIMULATION" | "META_CLOUD";
  sendTemplate(input: ProviderDispatchInput): Promise<ProviderDispatchResult>;
}

/**
 * Simulation Provider — zero external network requests.
 * Generates deterministic-format `wamid.sim_...` IDs for end-to-end auditability.
 */
export class SimulationWhatsAppProvider implements IWhatsAppProvider {
  readonly mode = "SIMULATION" as const;

  async sendTemplate(input: ProviderDispatchInput): Promise<ProviderDispatchResult> {
    const simMetaId = `wamid.sim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    console.log(
      `[WhatsApp Simulation Mode] Template "${input.templateName}" simulated for ${input.to} (Meta ID: ${simMetaId})`
    );
    return {
      ok: true,
      isSimulated: true,
      metaMessageId: simMetaId,
    };
  }
}

/**
 * Live Meta Cloud API Provider — strictly fail-closed unless `isRealWhatsAppSendingAllowed()` is true.
 */
export class MetaCloudWhatsAppProvider implements IWhatsAppProvider {
  readonly mode = "META_CLOUD" as const;
  constructor(private readonly config: WhatsAppConfig) {}

  async sendTemplate(input: ProviderDispatchInput): Promise<ProviderDispatchResult> {
    if (!isRealWhatsAppSendingAllowed()) {
      return {
        ok: false,
        isSimulated: true,
        errorCode: "WHATSAPP_REAL_SENDING_DISABLED",
        errorMessage: "Live WhatsApp sending is disabled; fail-closed simulation safety guard triggered.",
      };
    }

    if (!this.config.token || !this.config.phoneNumberId) {
      return {
        ok: false,
        isSimulated: false,
        errorCode: "WHATSAPP_CONFIG_ERROR",
        errorMessage:
          "Missing Meta WhatsApp credentials (WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID) in live mode.",
      };
    }

    try {
      const metaEndpoint = `${this.config.graphBaseUrl}/${this.config.phoneNumberId}/messages`;
      const response = await fetch(metaEndpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.config.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: input.to,
          type: "template",
          template: input.templatePayload,
        }),
      });

      const responseData = await response.json().catch(() => ({}));
      if (!response.ok || responseData.error) {
        const errDetail = responseData.error || { message: "Unknown Meta API error" };
        return {
          ok: false,
          isSimulated: false,
          errorCode: errDetail.code ? String(errDetail.code) : "META_API_ERROR",
          errorMessage: errDetail.message || "Failed to dispatch WhatsApp message",
          errorDetails: errDetail,
        };
      }

      return {
        ok: true,
        isSimulated: false,
        metaMessageId: responseData.messages?.[0]?.id,
      };
    } catch (netErr: any) {
      return {
        ok: false,
        isSimulated: false,
        errorCode: "NETWORK_ERROR",
        errorMessage: netErr?.message || "Network error while connecting to Meta WhatsApp API",
      };
    }
  }
}

export function getWhatsAppProvider(): IWhatsAppProvider {
  const config = getWhatsAppConfig();
  if (config.isSimulationMode || !isRealWhatsAppSendingAllowed()) {
    return new SimulationWhatsAppProvider();
  }
  return new MetaCloudWhatsAppProvider(config);
}
