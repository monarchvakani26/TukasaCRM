import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { getWhatsAppConfig } from "@/config/whatsapp";
import { verifyMetaWebhookSignature } from "@/lib/whatsapp/signature";
import { connectToDatabase } from "@/lib/db/mongodb";
import { WhatsAppMessageLog } from "@/lib/db/models/WhatsAppMessageLog";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { Customer } from "@/lib/db/models/Customer";
import { normalizePhone } from "@/lib/utils";
import { evaluateCampaignFailureWatchdog } from "@/lib/campaigns/campaign-service";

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
  const configuredVerifyToken = config.webhookVerifyToken;

  if (!configuredVerifyToken) {
    console.error("[WhatsApp Webhook] CRITICAL: WHATSAPP_WEBHOOK_VERIFY_TOKEN is not configured.");
    return NextResponse.json(
      { error: "Server configuration error: WHATSAPP_WEBHOOK_VERIFY_TOKEN is not configured." },
      { status: 500 }
    );
  }

  const isTokenMatch =
    typeof token === "string" &&
    token.length === configuredVerifyToken.length &&
    crypto.timingSafeEqual(
      Buffer.from(token, "utf8"),
      Buffer.from(configuredVerifyToken, "utf8")
    );

  if (mode === "subscribe" && isTokenMatch) {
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
      if (reason === "MISSING_APP_SECRET") {
        return NextResponse.json(
          { error: "Server configuration error: WHATSAPP_APP_SECRET is not configured.", reason },
          { status: 500 }
        );
      }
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
            // Concurrency Architecture: Uses atomic findOneAndUpdate with pre-condition status whitelist
            // to eliminate race conditions between duplicate simultaneous webhooks and guarantee exactly-once counting.
            let reconciledCampaignId: mongoose.Types.ObjectId | undefined;

            if (statusStr === "sent") {
              const updated = await WhatsAppCampaignRecipient.findOneAndUpdate(
                {
                  metaMessageId: metaId,
                  status: { $in: ["PENDING", "PROCESSING", "RECONCILIATION_REQUIRED"] },
                },
                {
                  $set: {
                    status: "SENT",
                    sentAt: timestamp,
                  },
                },
                { new: false }
              );

              if (updated) {
                reconciledCampaignId = updated.campaignId as any;
                const incFields: Record<string, number> = { sentCount: 1 };
                if (updated.status === "RECONCILIATION_REQUIRED") {
                  incFields.reconciliationRequiredCount = -1;
                }
                await WhatsAppCampaign.updateOne(
                  { _id: updated.campaignId },
                  { $inc: incFields }
                );
              }
            } else if (statusStr === "delivered") {
              const updated = await WhatsAppCampaignRecipient.findOneAndUpdate(
                {
                  metaMessageId: metaId,
                  status: { $in: ["SENT", "PROCESSING", "PENDING", "RECONCILIATION_REQUIRED"] },
                },
                {
                  $set: {
                    status: "DELIVERED",
                    deliveredAt: timestamp,
                  },
                },
                { new: false }
              );

              if (updated) {
                reconciledCampaignId = updated.campaignId as any;
                const incFields: Record<string, number> = { deliveredCount: 1 };
                if (updated.status === "RECONCILIATION_REQUIRED") {
                  incFields.reconciliationRequiredCount = -1;
                  incFields.sentCount = 1;
                }
                await WhatsAppCampaign.updateOne(
                  { _id: updated.campaignId },
                  { $inc: incFields }
                );
              } else {
                // If status is already READ, just record deliveredAt if missing without incrementing counters
                await WhatsAppCampaignRecipient.updateOne(
                  { metaMessageId: metaId, status: "READ", deliveredAt: { $exists: false } },
                  { $set: { deliveredAt: timestamp } }
                );
              }
            } else if (statusStr === "read") {
              const updated = await WhatsAppCampaignRecipient.findOneAndUpdate(
                {
                  metaMessageId: metaId,
                  status: { $in: ["SENT", "PROCESSING", "PENDING", "DELIVERED", "RECONCILIATION_REQUIRED"] },
                },
                {
                  $set: {
                    status: "READ",
                    readAt: timestamp,
                  },
                },
                { new: false }
              );

              if (updated) {
                reconciledCampaignId = updated.campaignId as any;
                const incFields: Record<string, number> = { readCount: 1 };
                if (updated.status === "RECONCILIATION_REQUIRED") {
                  incFields.reconciliationRequiredCount = -1;
                  incFields.sentCount = 1;
                  incFields.deliveredCount = 1;
                } else if (updated.status !== "DELIVERED") {
                  // Direct transition from SENT to READ without intermediate DELIVERED webhook
                  incFields.deliveredCount = 1;
                }
                await WhatsAppCampaign.updateOne(
                  { _id: updated.campaignId },
                  { $inc: incFields }
                );
              }
            } else if (statusStr === "failed") {
              const err = st.errors?.[0];
              const updated = await WhatsAppCampaignRecipient.findOneAndUpdate(
                {
                  metaMessageId: metaId,
                  status: { $in: ["SENT", "PROCESSING", "PENDING", "RECONCILIATION_REQUIRED"] },
                },
                {
                  $set: {
                    status: "FAILED",
                    failedAt: timestamp,
                    error: err?.title || err?.message || "Message delivery failed",
                    errorCode: String(err?.code || "DELIVERY_FAILED"),
                  },
                },
                { new: false }
              );

              if (updated) {
                reconciledCampaignId = updated.campaignId as any;
                const incFields: Record<string, number> = { failedCount: 1 };
                if (updated.status === "RECONCILIATION_REQUIRED") {
                  incFields.reconciliationRequiredCount = -1;
                } else if (updated.status === "SENT") {
                  incFields.sentCount = -1;
                }
                await WhatsAppCampaign.updateOne(
                  { _id: updated.campaignId },
                  { $inc: incFields }
                );

                // Trigger failure watchdog evaluation if campaign is in PROCESSING state
                await evaluateCampaignFailureWatchdog(updated.campaignId);
              }
            }

            // If a recipient was reconciled, check if the campaign is now fully resolved
            if (reconciledCampaignId) {
              const remainingUnresolved = await WhatsAppCampaignRecipient.countDocuments({
                campaignId: reconciledCampaignId,
                status: { $in: ["PENDING", "PROCESSING", "RECONCILIATION_REQUIRED"] },
              });
              if (remainingUnresolved === 0) {
                await WhatsAppCampaign.updateOne(
                  { _id: reconciledCampaignId, status: "PROCESSING" },
                  {
                    $set: { status: "COMPLETED", completedAt: new Date() },
                    $push: {
                      auditLog: {
                        action: "COMPLETED",
                        performedBy: "WEBHOOK_RECONCILIATION",
                        timestamp: new Date(),
                        details: "All campaign recipients resolved following webhook reconciliation. Campaign completed.",
                      },
                    },
                  }
                );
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
                const prevStatus = customer.whatsappConsent || "PENDING";
                const now = new Date();
                customer.whatsappConsent = "OPTED_OUT";
                customer.whatsappConsentUpdatedAt = now;
                customer.whatsappConsentSource = "WHATSAPP_INBOUND";
                customer.consentAuditLog = customer.consentAuditLog || [];
                customer.consentAuditLog.push({
                  previousStatus: prevStatus,
                  newStatus: "OPTED_OUT",
                  source: "WHATSAPP_INBOUND",
                  evidenceType: "INBOUND_KEYWORD",
                  referenceId: msg.id || `inbound-stop-${now.getTime()}`,
                  notes: `Inbound keyword: "${bodyText}"`,
                  performedBy: "WHATSAPP_INBOUND",
                  performedByName: "WhatsApp Inbound Webhook",
                  timestamp: now,
                });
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
                const prevStatus = customer.whatsappConsent || "PENDING";
                const now = new Date();
                const msgRef = msg.id || `inbound-start-${now.getTime()}`;
                customer.whatsappConsent = "CONSENTED";
                customer.whatsappConsentUpdatedAt = now;
                customer.whatsappConsentSource = "WHATSAPP_INBOUND";
                customer.consentEvidence = {
                  evidenceType: "INBOUND_KEYWORD",
                  referenceId: msgRef,
                  notes: `Customer replied "${bodyText}" via WhatsApp`,
                  recordedBy: "WHATSAPP_INBOUND",
                  recordedAt: now,
                };
                customer.consentAuditLog = customer.consentAuditLog || [];
                customer.consentAuditLog.push({
                  previousStatus: prevStatus,
                  newStatus: "CONSENTED",
                  source: "WHATSAPP_INBOUND",
                  evidenceType: "INBOUND_KEYWORD",
                  referenceId: msgRef,
                  notes: `Inbound keyword: "${bodyText}"`,
                  performedBy: "WHATSAPP_INBOUND",
                  performedByName: "WhatsApp Inbound Webhook",
                  timestamp: now,
                });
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

