import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { WhatsAppCampaign, IWhatsAppCampaignDocument } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient, IWhatsAppCampaignRecipientDocument } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { Customer } from "@/lib/db/models/Customer";
import { CustomerConsent } from "@/lib/db/models/CustomerConsent";
import { WhatsAppMessageLog } from "@/lib/db/models/WhatsAppMessageLog";
import { getFeatureConfig } from "@/config/features";
import { sendWhatsAppTemplateMessage, WhatsAppSendResult } from "@/lib/whatsapp/client";
import { acquireMarketingDispatchToken } from "@/lib/whatsapp/rate-limiter";
import { normalizePhone } from "@/lib/utils";
import { evaluateCampaignFailureWatchdog } from "@/lib/campaigns/campaign-service";

export const GLOBAL_MARKETING_COOLDOWN_DAYS = 7;
export const STALE_LOCK_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

export interface CampaignWorkerOptions {
  workerId?: string;
  batchSize?: number;
  campaignId?: string;
  maxDispatches?: number;
  simulateAmbiguousTimeoutForTest?: boolean;
  simulateFailureForTest?: boolean;
  simulateTransientFailureForTest?: boolean;
}

export interface CampaignWorkerResult {
  workerId: string;
  processed: number;
  succeeded: number;
  failed: number;
  skipped: number;
  reconciliationRequired: number;
  staleLocksReclaimed: number;
  details: Array<{
    recipientId: string;
    campaignId: string;
    phone: string;
    status: string;
    error?: string;
    skipReason?: string;
  }>;
}

/**
 * Reclaims stale worker locks older than 5 minutes.
 * Concurrency Safety Architecture:
 * - If attempts > 0: A worker previously claimed and may have attempted dispatch before dropping.
 *   To guarantee zero duplicate dispatches, it transitions to RECONCILIATION_REQUIRED (NEVER reset to PENDING!).
 * - Only if attempts === 0: Safe to release back to PENDING.
 */
export async function reclaimStaleCampaignLocks(staleBefore = new Date(Date.now() - STALE_LOCK_TIMEOUT_MS)): Promise<number> {
  await connectToDatabase();

  const staleRecipients = await WhatsAppCampaignRecipient.find({
    status: "PROCESSING",
    lockedAt: { $lt: staleBefore },
  });

  if (staleRecipients.length === 0) return 0;

  let reclaimedCount = 0;
  for (const recipient of staleRecipients) {
    if (recipient.attempts > 0) {
      // Possible partial dispatch / worker crash: Transition to RECONCILIATION_REQUIRED
      recipient.status = "RECONCILIATION_REQUIRED";
      recipient.error = "Worker process dropped during dispatch; reconciliation required before any retry.";
      await recipient.save();

      await WhatsAppCampaign.updateOne(
        { _id: recipient.campaignId },
        { $inc: { reconciliationRequiredCount: 1 } }
      );
    } else {
      // Locked but never attempted: Safe to release back to PENDING
      recipient.status = "PENDING";
      recipient.lockedAt = undefined;
      recipient.lockedBy = undefined;
      await recipient.save();
    }
    reclaimedCount++;
  }

  // Reset any leaked activeDispatches on campaigns that have no actively PROCESSING recipients
  const campaignsWithProcessing = await WhatsAppCampaignRecipient.distinct("campaignId", {
    status: "PROCESSING",
  });
  await WhatsAppCampaign.updateMany(
    {
      _id: { $nin: campaignsWithProcessing },
      activeDispatches: { $gt: 0 },
    },
    { $set: { activeDispatches: 0 } }
  );

  return reclaimedCount;
}

/**
 * Persistent Queue Worker Engine:
 * Atomically locks and processes eligible campaign recipients with pre-dispatch verification,
 * global rate limiting (10/sec), atomic customer cooldown management, and crash recovery.
 */
export async function processDueCampaignRecipients(
  options?: CampaignWorkerOptions
): Promise<CampaignWorkerResult> {
  await connectToDatabase();

  const workerId = options?.workerId || `mktg_worker_${process.pid || "cron"}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const batchSize = Math.min(50, Math.max(1, options?.batchSize || 10));
  const maxDispatches = options?.maxDispatches ?? batchSize;
  const now = new Date();

  const summary: CampaignWorkerResult = {
    workerId,
    processed: 0,
    succeeded: 0,
    failed: 0,
    skipped: 0,
    reconciliationRequired: 0,
    staleLocksReclaimed: 0,
    details: [],
  };

  if (!getFeatureConfig().whatsappCampaignsEnabled) {
    return summary;
  }

  // 1. Reclaim stale worker locks older than 5 minutes
  summary.staleLocksReclaimed = await reclaimStaleCampaignLocks();

  // 2. Discover active eligible campaigns (SCHEDULED with scheduledFor <= now, or PROCESSING)
  const campaignQuery: Record<string, any> = {
    status: { $in: ["SCHEDULED", "PROCESSING"] },
    isImmutable: true,
    errorThresholdHit: { $ne: true },
    $or: [
      { scheduledFor: { $exists: false } },
      { scheduledFor: null },
      { scheduledFor: { $lte: now } },
    ],
  };

  if (options?.campaignId) {
    campaignQuery._id = options.campaignId;
  }

  const activeCampaigns = await WhatsAppCampaign.find(campaignQuery);
  if (activeCampaigns.length === 0) {
    return summary;
  }

  const activeCampaignIds = activeCampaigns.map((c) => c._id);
  const campaignMap = new Map<string, IWhatsAppCampaignDocument>();
  for (const c of activeCampaigns) {
    campaignMap.set(c._id.toString(), c);

    // Transition SCHEDULED to PROCESSING upon initial worker claim
    if (c.status === "SCHEDULED") {
      await WhatsAppCampaign.updateOne(
        { _id: c._id, status: "SCHEDULED" },
        { $set: { status: "PROCESSING", startedAt: new Date() } }
      );
      c.status = "PROCESSING";
    }
  }

  // 3. Process recipients in bounded loop
  while (summary.processed < maxDispatches) {
    // Concurrency-Safe Atomic Claim: Only one worker can claim this recipient (respecting retry backoff)
    const recipient = await WhatsAppCampaignRecipient.findOneAndUpdate(
      {
        campaignId: { $in: activeCampaignIds },
        status: "PENDING",
        $or: [
          { nextRetryAt: { $exists: false } },
          { nextRetryAt: null },
          { nextRetryAt: { $lte: new Date() } },
        ],
      },
      {
        $set: {
          status: "PROCESSING",
          lockedAt: new Date(),
          lockedBy: workerId,
        },
        $inc: { attempts: 1 },
      },
      { new: true }
    );

    if (!recipient) {
      // No more pending recipients available across active campaigns
      break;
    }

    summary.processed++;

    // 4. PRE-DISPATCH CHECK 1: Live Campaign Status
    const campaignIdStr = recipient.campaignId.toString();
    const liveCampaign = await WhatsAppCampaign.findById(recipient.campaignId);
    if (!liveCampaign || liveCampaign.status === "PAUSED" || liveCampaign.status === "CANCELLED" || liveCampaign.errorThresholdHit) {
      // Unattempted lock: release safely back to PENDING so recipient is preserved for future resume
      recipient.status = "PENDING";
      recipient.lockedAt = undefined;
      recipient.lockedBy = undefined;
      recipient.attempts = Math.max(0, recipient.attempts - 1);
      await recipient.save();

      // Halt processing this campaign in current worker batch
      break;
    }

    // 5. PRE-DISPATCH CHECK 2: Live Customer Record Re-Read
    const liveCustomer = await Customer.findById(recipient.customerId);
    if (!liveCustomer) {
      recipient.status = "SKIPPED";
      recipient.skipReason = "CUSTOMER_NOT_FOUND";
      await recipient.save();

      await WhatsAppCampaign.updateOne({ _id: recipient.campaignId }, { $inc: { excludedCount: 1 } });
      summary.skipped++;
      summary.details.push({
        recipientId: recipient._id.toString(),
        campaignId: campaignIdStr,
        phone: recipient.recipientPhone,
        status: "SKIPPED",
        skipReason: "CUSTOMER_NOT_FOUND",
      });
      continue;
    }

    // 6. PRE-DISPATCH CHECK 3: Consent Inviolability
    if (liveCustomer.whatsappConsent === "OPTED_OUT") {
      recipient.status = "SKIPPED";
      recipient.skipReason = "CUSTOMER_OPTED_OUT";
      await recipient.save();

      await WhatsAppCampaign.updateOne(
        { _id: recipient.campaignId },
        { $inc: { excludedCount: 1, optOutCount: 1 } }
      );
      summary.skipped++;
      summary.details.push({
        recipientId: recipient._id.toString(),
        campaignId: campaignIdStr,
        phone: recipient.recipientPhone,
        status: "SKIPPED",
        skipReason: "CUSTOMER_OPTED_OUT",
      });
      continue;
    }

    if (liveCustomer.whatsappConsent !== "CONSENTED") {
      recipient.status = "SKIPPED";
      recipient.skipReason = "CONSENT_NOT_GRANTED";
      await recipient.save();

      await WhatsAppCampaign.updateOne({ _id: recipient.campaignId }, { $inc: { excludedCount: 1 } });
      summary.skipped++;
      summary.details.push({
        recipientId: recipient._id.toString(),
        campaignId: campaignIdStr,
        phone: recipient.recipientPhone,
        status: "SKIPPED",
        skipReason: "CONSENT_NOT_GRANTED",
      });
      continue;
    }

    const normalizedConsent = await CustomerConsent.findOne({ customerId: liveCustomer._id }).lean();
    if (normalizedConsent?.whatsapp?.status === "OPTED_OUT") {
      recipient.status = "SKIPPED";
      recipient.skipReason = "CUSTOMER_OPTED_OUT";
      await recipient.save();

      await WhatsAppCampaign.updateOne(
        { _id: recipient.campaignId },
        { $inc: { excludedCount: 1, optOutCount: 1 } }
      );
      summary.skipped++;
      summary.details.push({
        recipientId: recipient._id.toString(),
        campaignId: campaignIdStr,
        phone: recipient.recipientPhone,
        status: "SKIPPED",
        skipReason: "CUSTOMER_OPTED_OUT",
      });
      continue;
    }

    // 7. PRE-DISPATCH CHECK 4: Customer Lifecycle Status
    if (liveCustomer.status === "BLOCKED" || liveCustomer.status === "INACTIVE") {
      const skipReason = `CUSTOMER_${liveCustomer.status}`;
      recipient.status = "SKIPPED";
      recipient.skipReason = skipReason;
      await recipient.save();

      await WhatsAppCampaign.updateOne({ _id: recipient.campaignId }, { $inc: { excludedCount: 1 } });
      summary.skipped++;
      summary.details.push({
        recipientId: recipient._id.toString(),
        campaignId: campaignIdStr,
        phone: recipient.recipientPhone,
        status: "SKIPPED",
        skipReason,
      });
      continue;
    }

    // 8. PRE-DISPATCH CHECK 5: Phone Number Validity
    const normalized10 = normalizePhone(recipient.recipientPhone);
    if (!/^\d{10}$/.test(normalized10)) {
      recipient.status = "SKIPPED";
      recipient.skipReason = "INVALID_PHONE_NUMBER";
      await recipient.save();

      await WhatsAppCampaign.updateOne({ _id: recipient.campaignId }, { $inc: { excludedCount: 1 } });
      summary.skipped++;
      summary.details.push({
        recipientId: recipient._id.toString(),
        campaignId: campaignIdStr,
        phone: recipient.recipientPhone,
        status: "SKIPPED",
        skipReason: "INVALID_PHONE_NUMBER",
      });
      continue;
    }

    // 9. PRE-DISPATCH CHECK 6 & ATOMIC COOLDOWN CHECK:
    // Concurrency guarantee: Two simultaneous campaigns targeting the same customer must not both dispatch.
    // Atomically reserve customer eligibility with an in-flight cooldown reservation.
    const inFlightCooldownUntil = new Date(Date.now() + 60_000); // 1-minute in-flight lock
    const cooldownClaim = await Customer.findOneAndUpdate(
      {
        _id: liveCustomer._id,
        whatsappConsent: "CONSENTED",
        status: { $nin: ["BLOCKED", "INACTIVE"] },
        $or: [
          { marketingCooldownUntil: { $exists: false } },
          { marketingCooldownUntil: null },
          { marketingCooldownUntil: { $lte: new Date() } },
        ],
      },
      {
        $set: {
          marketingCooldownUntil: inFlightCooldownUntil,
          lastMarketingMessageAt: new Date(),
        },
      },
      { new: false } // returns document before update to preserve original cooldown state
    );

    if (!cooldownClaim) {
      // Another campaign or message just updated this customer's cooldown!
      recipient.status = "SKIPPED";
      recipient.skipReason = "ACTIVE_MARKETING_COOLDOWN";
      await recipient.save();

      await WhatsAppCampaign.updateOne({ _id: recipient.campaignId }, { $inc: { excludedCount: 1 } });
      summary.skipped++;
      summary.details.push({
        recipientId: recipient._id.toString(),
        campaignId: campaignIdStr,
        phone: recipient.recipientPhone,
        status: "SKIPPED",
        skipReason: "ACTIVE_MARKETING_COOLDOWN",
      });
      continue;
    }

    // 10. GLOBAL RATE LIMITER TOKEN ACQUISITION
    // Enforces configurable campaign limit capped at max 10 messages/sec globally
    const effectiveRateLimit = Math.min(10, Math.max(1, liveCampaign.rateLimitPerSecond || 10));
    const tokenResult = await acquireMarketingDispatchToken({
      limitPerSec: effectiveRateLimit,
      waitForToken: true,
      maxWaitMs: 3000,
      smoothPacing: true,
    });

    if (!tokenResult.acquired) {
      // Global rate limit exhausted and wait timed out; release recipient back to PENDING
      // AND release the in-flight cooldown reservation so failed-before-dispatch does NOT leave an incorrect cooldown
      if (cooldownClaim.marketingCooldownUntil) {
        await Customer.updateOne(
          { _id: liveCustomer._id },
          { $set: { marketingCooldownUntil: cooldownClaim.marketingCooldownUntil } }
        );
      } else {
        await Customer.updateOne(
          { _id: liveCustomer._id },
          { $unset: { marketingCooldownUntil: "" } }
        );
      }

      recipient.status = "PENDING";
      recipient.lockedAt = undefined;
      recipient.lockedBy = undefined;
      recipient.attempts = Math.max(0, recipient.attempts - 1);
      await recipient.save();
      continue;
    }

    // 10.5 CONCURRENCY-SAFE ATOMIC DISPATCH LEASE (DISTRIBUTED DISPATCH GATE)
    // Atomically increments activeDispatches iff campaign is still in PROCESSING state and errorThresholdHit is false.
    // Closes any possible race window between checking campaign status and initiating the outbound Meta transport call.
    const dispatchLease = await WhatsAppCampaign.findOneAndUpdate(
      {
        _id: recipient.campaignId,
        status: "PROCESSING",
        errorThresholdHit: { $ne: true },
      },
      {
        $inc: { activeDispatches: 1 },
      },
      { new: true }
    );

    if (!dispatchLease) {
      // Campaign was PAUSED, CANCELLED, or hit error threshold right before dispatch!
      // Roll back the in-flight cooldown reservation so customer eligibility is preserved
      if (cooldownClaim.marketingCooldownUntil) {
        await Customer.updateOne(
          { _id: liveCustomer._id },
          { $set: { marketingCooldownUntil: cooldownClaim.marketingCooldownUntil } }
        );
      } else {
        await Customer.updateOne(
          { _id: liveCustomer._id },
          { $unset: { marketingCooldownUntil: "" } }
        );
      }

      recipient.status = "PENDING";
      recipient.lockedAt = undefined;
      recipient.lockedBy = undefined;
      recipient.attempts = Math.max(0, recipient.attempts - 1);
      await recipient.save();
      break;
    }

    try {
      // 11. SIMULATE / DISPATCH VIA WHATSAPP CLIENT
      let sendResult: WhatsAppSendResult;
      try {
        if (options?.simulateAmbiguousTimeoutForTest) {
          // Trigger simulated ambiguous network timeout
          throw new Error("Simulated network timeout connecting to Meta Graph API");
        }

        if (options?.simulateFailureForTest || options?.simulateTransientFailureForTest) {
          sendResult = {
            success: false,
            status: "FAILED",
            error: options?.simulateTransientFailureForTest
              ? "Simulated transient provider error (429/503)"
              : "Simulated Meta template rejection for failure watchdog test",
            isSimulated: true,
          };
        } else {
          sendResult = await sendWhatsAppTemplateMessage({
            recipientPhone: recipient.recipientPhone,
            templateName: liveCampaign.templateName as any,
            parameters: {
              ...liveCampaign.templateParameters,
              customerName: recipient.recipientName,
            },
            customerId: liveCustomer._id.toString(),
            messageCategory: "MARKETING",
            idempotencyKey: recipient.idempotencyKey,
          });
        }
      } catch (dispatchErr: any) {
        // AMBIGUOUS OUTCOME: Worker crashed or network dropped during transport
        // CRITICAL RULE: NEVER blindly retry ambiguous outcomes!
        recipient.status = "RECONCILIATION_REQUIRED";
        recipient.error = `Ambiguous dispatch outcome: ${dispatchErr.message || "Network timeout"}. Manual or status reconciliation required before retry.`;
        await recipient.save();

        // Enforce 7-day safety cooldown on customer using $max so it never shortens an existing longer cooldown
        const safetyCooldownUntil = new Date(Date.now() + GLOBAL_MARKETING_COOLDOWN_DAYS * 86400000);
        await Customer.updateOne(
          { _id: liveCustomer._id },
          {
            $max: { marketingCooldownUntil: safetyCooldownUntil },
            $set: { lastMarketingMessageAt: new Date() },
          }
        );

        await WhatsAppCampaign.updateOne(
          { _id: recipient.campaignId },
          { $inc: { reconciliationRequiredCount: 1 } }
        );

        summary.reconciliationRequired++;
        summary.details.push({
          recipientId: recipient._id.toString(),
          campaignId: campaignIdStr,
          phone: recipient.recipientPhone,
          status: "RECONCILIATION_REQUIRED",
          error: recipient.error,
        });
        continue;
      }

      // 12. EVALUATE DISPATCH OUTCOME
      if (sendResult.success || sendResult.status === "SENT") {
        recipient.status = "SENT";
        recipient.metaMessageId = sendResult.metaMessageId;
        if (sendResult.messageId) {
          recipient.messageLogId = new mongoose.Types.ObjectId(sendResult.messageId);
        }
        recipient.sentAt = new Date();
        await recipient.save();

        // Set global 7-day marketing cooldown on customer using $max so it never shortens an existing longer cooldown
        const cooldownUntil = new Date(Date.now() + GLOBAL_MARKETING_COOLDOWN_DAYS * 86400000);
        await Customer.updateOne(
          { _id: liveCustomer._id },
          {
            $max: { marketingCooldownUntil: cooldownUntil },
            $set: { lastMarketingMessageAt: new Date() },
          }
        );

        // Increment campaign sent count
        await WhatsAppCampaign.updateOne(
          { _id: recipient.campaignId },
          { $inc: { sentCount: 1 } }
        );

        summary.succeeded++;
        summary.details.push({
          recipientId: recipient._id.toString(),
          campaignId: campaignIdStr,
          phone: recipient.recipientPhone,
          status: "SENT",
        });
      } else {
        const maxAttempts = recipient.maxAttempts || 3;
        const canRetryWithBackoff =
          (Boolean(options?.simulateTransientFailureForTest) || !options?.simulateFailureForTest) &&
          recipient.attempts < maxAttempts;

        if (canRetryWithBackoff) {
          // Release cooldown reservation so customer can still be retried
          if (cooldownClaim.marketingCooldownUntil) {
            await Customer.updateOne(
              { _id: liveCustomer._id },
              { $set: { marketingCooldownUntil: cooldownClaim.marketingCooldownUntil } }
            );
          } else {
            await Customer.updateOne(
              { _id: liveCustomer._id },
              { $unset: { marketingCooldownUntil: "" } }
            );
          }

          const backoffMs = Math.pow(2, Math.max(0, recipient.attempts - 1)) * 30_000;
          recipient.status = "PENDING";
          recipient.lockedAt = undefined;
          recipient.lockedBy = undefined;
          recipient.nextRetryAt = new Date(Date.now() + backoffMs);
          recipient.error = sendResult.error || "Transient dispatch error; scheduled for backoff retry";
          await recipient.save();

          summary.details.push({
            recipientId: recipient._id.toString(),
            campaignId: campaignIdStr,
            phone: recipient.recipientPhone,
            status: "RETRY_SCHEDULED",
            error: recipient.error,
          });
        } else {
          recipient.status = "FAILED";
          recipient.error = sendResult.error || "Meta rejected template dispatch";
          recipient.failedAt = new Date();
          await recipient.save();

          await WhatsAppCampaign.updateOne(
            { _id: recipient.campaignId },
            { $inc: { failedCount: 1 } }
          );

          // Evaluate failure watchdog (> 5% failures after >= 20 attempts)
          const watchdog = await evaluateCampaignFailureWatchdog(recipient.campaignId);
          if (watchdog.triggered) {
            // Watchdog automatically paused campaign due to error threshold; halt worker
            break;
          }

          summary.failed++;
          summary.details.push({
            recipientId: recipient._id.toString(),
            campaignId: campaignIdStr,
            phone: recipient.recipientPhone,
            status: "FAILED",
            error: recipient.error,
          });
        }
      }
    } finally {
      // ALWAYS decrement activeDispatches when transport completes or aborts
      await WhatsAppCampaign.updateOne(
        { _id: recipient.campaignId },
        { $inc: { activeDispatches: -1 } }
      );
    }
  }

  // 13. Campaign Completion Check: Cannot complete while unresolved recipients remain
  for (const campaignId of activeCampaignIds) {
    const unresolvedCount = await WhatsAppCampaignRecipient.countDocuments({
      campaignId,
      status: { $in: ["PENDING", "PROCESSING", "RECONCILIATION_REQUIRED"] },
    });

    if (unresolvedCount === 0) {
      await WhatsAppCampaign.updateOne(
        { _id: campaignId, status: "PROCESSING" },
        {
          $set: {
            status: "COMPLETED",
            completedAt: new Date(),
          },
          $push: {
            auditLog: {
              action: "COMPLETED",
              performedBy: "SYSTEM_WORKER",
              timestamp: new Date(),
              details: "All recipients processed and resolved. Campaign transitioned to COMPLETED.",
            },
          },
        }
      );
    }
  }

  return summary;
}

/**
 * Simulation-only helper: simulates delivery/read webhook state transitions for
 * SENT recipients so analytics and delivery status pipelines can be demonstrated
 * end-to-end without calling any external Meta endpoint.
 */
export async function simulateCampaignDeliveryUpdates(campaignId?: string): Promise<{
  deliveredUpdated: number;
  readUpdated: number;
}> {
  const features = getFeatureConfig();
  if (!features.isSimulationMode || features.whatsappRealSending) {
    throw new Error("Delivery status simulation is only allowed when running in simulation mode.");
  }

  await connectToDatabase();
  const { reconcileCampaignCounters } = await import("@/lib/campaigns/campaign-service");
  const now = new Date();

  const deliveredFilter: Record<string, any> = {
    status: "DELIVERED",
    metaMessageId: { $regex: /^wamid\.sim_/ },
  };
  if (campaignId) deliveredFilter.campaignId = campaignId;

  let readUpdated = 0;
  const delivRecipients = await WhatsAppCampaignRecipient.find(deliveredFilter).limit(25);
  for (const r of delivRecipients) {
    r.status = "READ";
    r.readAt = now;
    await r.save();
    readUpdated++;

    if (r.messageLogId) {
      await WhatsAppMessageLog.updateOne(
        { _id: r.messageLogId, status: { $in: ["SENT", "DELIVERED"] } },
        { $set: { status: "READ", readAt: now } }
      );
    }
  }

  const filter: Record<string, any> = {
    status: "SENT",
    metaMessageId: { $regex: /^wamid\.sim_/ },
  };
  if (campaignId) filter.campaignId = campaignId;

  const sentRecipients = await WhatsAppCampaignRecipient.find(filter).limit(50);
  let deliveredUpdated = 0;

  for (const r of sentRecipients) {
    r.status = "DELIVERED";
    r.deliveredAt = now;
    await r.save();
    deliveredUpdated++;

    if (r.messageLogId) {
      await WhatsAppMessageLog.updateOne(
        { _id: r.messageLogId, status: "SENT" },
        { $set: { status: "DELIVERED", deliveredAt: now } }
      );
    }
  }

  const touchedIds = Array.from(
    new Set([
      ...sentRecipients.map((r) => r.campaignId.toString()),
      ...delivRecipients.map((r) => r.campaignId.toString()),
    ])
  );
  for (const cId of touchedIds) {
    await reconcileCampaignCounters(cId);
  }

  return { deliveredUpdated, readUpdated };
}
