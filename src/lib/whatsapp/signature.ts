import crypto from "crypto";
import { getWhatsAppConfig } from "@/config/whatsapp";

/**
 * Validates Meta x-hub-signature-256 header using SHA-256 HMAC.
 * Uses crypto.timingSafeEqual to prevent timing attacks.
 *
 * @param rawBody The unparsed raw request body string or Buffer
 * @param signatureHeader The value of x-hub-signature-256 header (e.g. "sha256=abcdef...")
 */
export function verifyMetaWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | null | undefined
): { isValid: boolean; reason?: string } {
  const { appSecret, isSimulationMode } = getWhatsAppConfig();

  // If no app secret is configured and in simulation mode, allow with flag
  if (!appSecret) {
    if (isSimulationMode) {
      return { isValid: true, reason: "SIMULATION_MODE_NO_SECRET" };
    }
    return { isValid: false, reason: "MISSING_APP_SECRET" };
  }

  if (!signatureHeader) {
    return { isValid: false, reason: "MISSING_SIGNATURE_HEADER" };
  }

  const parts = signatureHeader.split("=");
  if (parts.length !== 2 || parts[0] !== "sha256") {
    return { isValid: false, reason: "MALFORMED_SIGNATURE_HEADER" };
  }

  const expectedSignature = parts[1].trim();

  try {
    const hmac = crypto.createHmac("sha256", appSecret);
    const bodyBuffer = typeof rawBody === "string" ? Buffer.from(rawBody, "utf8") : rawBody;
    hmac.update(bodyBuffer);
    const computedSignature = hmac.digest("hex");

    const expectedBuffer = Buffer.from(expectedSignature, "utf8");
    const computedBuffer = Buffer.from(computedSignature, "utf8");

    if (expectedBuffer.length !== computedBuffer.length) {
      return { isValid: false, reason: "SIGNATURE_LENGTH_MISMATCH" };
    }

    const match = crypto.timingSafeEqual(expectedBuffer, computedBuffer);
    if (!match) {
      return { isValid: false, reason: "SIGNATURE_MISMATCH" };
    }

    return { isValid: true };
  } catch (err: any) {
    return { isValid: false, reason: `VERIFICATION_ERROR: ${err.message}` };
  }
}

