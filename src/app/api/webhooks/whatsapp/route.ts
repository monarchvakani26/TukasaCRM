import { NextRequest, NextResponse } from "next/server";
import { getWhatsAppConfig } from "@/config/whatsapp";
import { verifyMetaWebhookSignature } from "@/lib/whatsapp/signature";
import { connectToDatabase } from "@/lib/db/mongodb";
import { WhatsAppMessageLog } from "@/lib/db/models/WhatsAppMessageLog";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { Customer } from "@/lib/db/models/Customer";
import { normalizePhone } from "@/lib/utils";

export const dynamic = "force-dynamic";

/**
 * GET /api/webhooks/whatsapp
 * Meta WhatsApp Webhook Setup Verification Challenge
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  const config = getWhatsAppConfig();
  const configuredVerifyToken = config.webhookVerifyToken || "tukasa_salon_webhook_verify_token";

  if (mode === "subscribe" && token === configuredVerifyToken) {
    console.log("[WhatsApp Webhook] Challenge verified successfully.");
    return new Response(challenge || "", {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  console.warn("[WhatsApp Webhook] Verification failed. Token mismatch or missing mode.");
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

/**
 * POST /api/webhooks/whatsapp
 * Real-time processing for Message Statuses (sent, delivered, read, failed)
 * and Inbound Customer Replies (including STOP / START consent management).
 */
export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signatureHeader = req.headers.get("x-hub-signature-256");

    // 1. Verify Meta HMAC SHA-256 Signature
    const { isValid, reason } = verifyMetaWebhookSignature(rawBody, signatureHeader);
    if (!isValid) {
      console.warn(`[WhatsApp Webhook] Signature rejection: ${reason}`);
      return NextResponse.json({ error: "Invalid signature", reason }, { status: 401 });
    }

    const payload = JSON.parse(rawBody);

    // Meta sends { object: "whatsapp_business_account", entry: [ ... ] }
    if (payload.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) {
      return NextResponse.json({ status: "ignored" }, { status: 200 });
    }

    await connectToDatabase();

    for (const entry of payload.entry) {
      const changes = entry.changes || [];
      for (const change of changes) {
        if (change.field !== "messages" || !change.value) continue;

        const value = change.value;

        // A. Handle Status Updates (sent, delivered, read, failed)
        if (Array.isArray(value.statuses)) {
          for (const st of value.statuses) {
            const metaId = st.id;
            const statusStr = st.status?.toLowerCase();
            const timestamp = st.timestamp ? new Date(parseInt(st.timestamp, 10) * 1000) : new Date();

            const existingLog = await WhatsAppMessageLog.findOne({ metaMessageId: metaId });

            if (existingLog) {
              const currentStatus = existingLog.status;

              // Anti-regression state machine: never regress from READ or DELIVERED to lower states
              if (statusStr === "sent" && currentStatus === "QUEUED") {
                existingLog.status = "SENT";
                existingLog.sentAt = timestamp;
                await existingLog.save();
              } else if (statusStr === "delivered") {
                // If message is already marked READ, keep READ but record deliveredAt if missing
                if (currentStatus === "QUEUED" || currentStatus === "SENT") {
                  existingLog.status = "DELIVERED";
                  existingLog.deliveredAt = timestamp;
                  await existingLog.save();
                } else if (currentStatus === "READ" && !existingLog.deliveredAt) {
                  existingLog.deliveredAt = timestamp;
                  await existingLog.save();
                }
              } else if (statusStr === "read") {
                if (currentStatus !== "READ") {
                  existingLog.status = "READ";
                  existingLog.readAt = timestamp;
                  if (!existingLog.deliveredAt) existingLog.deliveredAt = timestamp;
                  await existingLog.save();
                }
              } else if (statusStr === "failed") {
                // Cannot mark as failed if message was already confirmed delivered or read
                if (currentStatus !== "DELIVERED" && currentStatus !== "READ") {
                  existingLog.status = "FAILED";
                  existingLog.failedAt = timestamp;
                  const err = st.errors?.[0];
                  if (err) {
                    existingLog.error = {
                      code: String(err.code || "DELIVERY_FAILED"),
                      message: err.title || err.message || "Message delivery failed",
                      details: err,
                    };
                  }
                  await existingLog.save();
                }
              }
            } else {
              console.log(`[WhatsApp Webhook] Status event for untracked messageId: ${metaId}`);
            }

            // Campaign Recipient Status & Exactly-Once Counter Updates
            const recipient = await WhatsAppCampaignRecipient.findOne({ metaMessageId: metaId });
            if (recipient) {
              const recCurrentStatus = recipient.status;

              if (statusStr === "sent" && (recCurrentStatus === "PENDING" || recCurrentStatus === "PROCESSING")) {
                recipient.status = "SENT";
                recipient.sentAt = timestamp;
                await recipient.save();
              } else if (statusStr === "delivered") {
                if (recCurrentStatus === "SENT" || recCurrentStatus === "PROCESSING" || recCurrentStatus === "PENDING") {
                  recipient.status = "DELIVERED";
                  recipient.deliveredAt = timestamp;
                  await recipient.save();
                  // Exactly-once increment of deliveredCount
                  await WhatsAppCampaign.updateOne(
                    { _id: recipient.campaignId },
                    { $inc: { deliveredCount: 1 } }
                  );
                } else if (recCurrentStatus === "READ" && !recipient.deliveredAt) {
                  recipient.deliveredAt = timestamp;
                  await recipient.save();
                }
              } else if (statusStr === "read") {
                if (recCurrentStatus !== "READ") {
                  const wasDeliveredAlready = (recCurrentStatus === "DELIVERED");
                  recipient.status = "READ";
                  recipient.readAt = timestamp;
                  if (!recipient.deliveredAt) recipient.deliveredAt = timestamp;
                  await recipient.save();

                  const incFields: Record<string, number> = { readCount: 1 };
                  if (!wasDeliveredAlready) {
                    incFields.deliveredCount = 1;
                  }
                  await WhatsAppCampaign.updateOne(
                    { _id: recipient.campaignId },
                    { $inc: incFields }
                  );
                }
              } else if (statusStr === "failed") {
                if (recCurrentStatus !== "DELIVERED" && recCurrentStatus !== "READ" && recCurrentStatus !== "FAILED") {
                  recipient.status = "FAILED";
                  recipient.failedAt = timestamp;
                  const err = st.errors?.[0];
                  if (err) {
                    recipient.error = err.title || err.message || "Message delivery failed";
                    recipient.errorCode = String(err.code || "DELIVERY_FAILED");
                  }
                  await recipient.save();
                  await WhatsAppCampaign.updateOne(
                    { _id: recipient.campaignId },
                    { $inc: { failedCount: 1 } }
                  );
                }
              }
            }
          }
        }

        // B. Handle Inbound Customer Messages & Opt-Outs
        if (Array.isArray(value.messages)) {
          for (const msg of value.messages) {
            const fromPhone = msg.from; // e.g. "919816012345"
            const bodyText = msg.text?.body?.trim() || "";
            const normalized10 = normalizePhone(fromPhone);

            // Find associated customer record
            const customer = await Customer.findOne({ phone: normalized10 });

            // Record inbound message
            await WhatsAppMessageLog.create({
              recipientPhone: fromPhone,
              customerId: customer?._id,
              direction: "INBOUND",
              messageType: "TEXT",
              bodyText,
              status: "READ",
              metaMessageId: msg.id,
              readAt: new Date(),
            });

            const upperBody = bodyText.toUpperCase();

            // Opt-Out keyword processing ("STOP", "UNSUBSCRIBE", "OPT OUT")
            if (
              upperBody === "STOP" ||
              upperBody === "UNSUBSCRIBE" ||
              upperBody === "OPTOUT" ||
              upperBody === "OPT OUT"
            ) {
              if (customer) {
                customer.whatsappConsent = "OPTED_OUT";
                customer.whatsappConsentUpdatedAt = new Date();
                customer.whatsappConsentSource = "WHATSAPP_INBOUND";
                await customer.save();
                console.log(
                  `[WhatsApp Consent] Customer ${customer.phone} successfully OPTED_OUT via inbound keyword.`
                );
              }
            } else if (
              upperBody === "START" ||
              upperBody === "UNSTOP" ||
              upperBody === "SUBSCRIBE"
            ) {
              if (customer) {
                customer.whatsappConsent = "CONSENTED";
                customer.whatsappConsentUpdatedAt = new Date();
                customer.whatsappConsentSource = "WHATSAPP_INBOUND";
                await customer.save();
                console.log(
                  `[WhatsApp Consent] Customer ${customer.phone} successfully CONSENTED via inbound keyword.`
                );
              }
            }
          }
        }
      }
    }

    return NextResponse.json({ status: "success" }, { status: 200 });
  } catch (err: any) {
    console.error("[WhatsApp Webhook Error]:", err);
    return NextResponse.json(
      { error: "Webhook processing error", details: err.message },
      { status: 500 }
    );
  }
}

