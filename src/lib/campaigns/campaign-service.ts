import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { WhatsAppCampaign, IWhatsAppCampaignDocument } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { SavedAudienceSegment } from "@/lib/db/models/SavedAudienceSegment";
import { Customer } from "@/lib/db/models/Customer";
import {
  validateAndSanitizeAudienceFilter,
  resolveExtendedAudienceFilterQuery,
  calculateAudienceBreakdown,
  SegmentationBreakdown,
} from "@/lib/segments/query-builder";
import { getFeatureConfig } from "@/config/features";
import {
  validateTemplateParameters,
  isMarketingTemplate,
  ApprovedTemplateName,
} from "@/lib/whatsapp/templates";
import { IAudienceFilter, RecipientDeliveryStatus } from "@/types/models";

const RECIPIENT_BATCH_SIZE = 500;

export interface CreateCampaignInput {
  name: string;
  description?: string;
  offerTitle?: string;
  offerDescription?: string;
  messageContent?: string;
  campaignStartDate?: string | Date;
  campaignEndDate?: string | Date;
  audienceMode?: "ALL_ELIGIBLE" | "ACTIVE_MEMBERS" | "EXPIRING_MEMBERS" | "CUSTOM";
  rateLimitPerSecond?: number;
  templateName: string;
  templateLanguage?: string;
  templateParameters?: Record<string, string>;
  audienceFilter?: IAudienceFilter;
  scheduledFor?: string | Date;
  creationIdempotencyKey?: string;
  createdBy: string;
}

export interface UpdateCampaignInput {
  name?: string;
  description?: string;
  offerTitle?: string;
  offerDescription?: string;
  messageContent?: string;
  campaignStartDate?: string | Date | null;
  campaignEndDate?: string | Date | null;
  audienceMode?: "ALL_ELIGIBLE" | "ACTIVE_MEMBERS" | "EXPIRING_MEMBERS" | "CUSTOM";
  rateLimitPerSecond?: number;
  templateName?: string;
  templateLanguage?: string;
  templateParameters?: Record<string, string>;
  audienceFilter?: IAudienceFilter;
  scheduledFor?: string | Date | null;
  updatedBy: string;
}

/**
 * Validates marketing template name and parameters.
 * Dynamic recipient name is populated at dispatch; other required params must be present.
 */
export function validateCampaignTemplate(
  templateName: string,
  parameters: Record<string, any> = {}
): void {
  if (!templateName || typeof templateName !== "string") {
    throw new Error("Template name is required.");
  }

  if (!isMarketingTemplate(templateName)) {
    throw new Error(
      `Template '${templateName}' is not an approved MARKETING template. Promotional campaigns only permit MARKETING templates.`
    );
  }

  // Provide placeholder for recipient-level customerName during campaign definition check
  const testParams = {
    ...parameters,
    customerName: parameters.customerName || "{{customerName}}",
  };

  const validation = validateTemplateParameters(templateName, testParams);
  if (!validation.valid) {
    throw new Error(`Template parameter validation failed: ${validation.errors.join("; ")}`);
  }
}

/**
 * Creates a new campaign in DRAFT status.
 * If creationIdempotencyKey is supplied and matches an existing campaign, returns that campaign.
 */
export async function createCampaignDraft(input: CreateCampaignInput): Promise<{
  campaign: IWhatsAppCampaignDocument;
  breakdown: SegmentationBreakdown;
  isExisting: boolean;
}> {
  await connectToDatabase();

  // 1. Idempotency Check
  if (input.creationIdempotencyKey) {
    const existing = await WhatsAppCampaign.findOne({
      creationIdempotencyKey: input.creationIdempotencyKey,
    });
    if (existing) {
      const breakdown = await calculateAudienceBreakdown(existing.audienceFilter || {});
      return { campaign: existing, breakdown, isExisting: true };
    }
  }

  // 2. Validate Template & Parameters
  validateCampaignTemplate(input.templateName, input.templateParameters);

  // 3. Resolve & Sanitize Audience Filter
  let effectiveFilter: IAudienceFilter = {};
  if (input.audienceFilter?.segmentId) {
    const savedSegment = await SavedAudienceSegment.findById(input.audienceFilter.segmentId);
    if (!savedSegment) {
      throw new Error(`Saved audience segment '${input.audienceFilter.segmentId}' not found.`);
    }
    // Deep copy criteria from saved segment at draft creation time
    effectiveFilter = {
      ...savedSegment.criteria,
      segmentId: savedSegment._id.toString(),
    };
  } else if (input.audienceFilter) {
    effectiveFilter = input.audienceFilter;
  }

    if (input.audienceMode && !effectiveFilter.audienceMode) {
      effectiveFilter.audienceMode = input.audienceMode;
    }

    const sanitizedFilter = validateAndSanitizeAudienceFilter(effectiveFilter);

  // 4. Calculate Audience Preview Metrics
  const breakdown = await calculateAudienceBreakdown(sanitizedFilter);

  // 5. Parse scheduled date if provided
  let scheduledDate: Date | undefined;
  if (input.scheduledFor) {
    const parsed = new Date(input.scheduledFor);
    if (isNaN(parsed.getTime())) {
      throw new Error("Invalid scheduledFor datetime format.");
    }
    if (parsed <= new Date()) {
      throw new Error("scheduledFor datetime must be in the future.");
    }
    scheduledDate = parsed;
  }

  // 6. Persist DRAFT campaign
  const campaign = await WhatsAppCampaign.create({
    name: input.name.trim(),
    description: input.description?.trim(),
    offerTitle: input.offerTitle?.trim(),
    offerDescription: input.offerDescription?.trim(),
    messageContent: input.messageContent?.trim(),
    campaignStartDate: input.campaignStartDate ? new Date(input.campaignStartDate) : undefined,
    campaignEndDate: input.campaignEndDate ? new Date(input.campaignEndDate) : undefined,
    audienceMode: input.audienceMode || sanitizedFilter.audienceMode || "CUSTOM",
    rateLimitPerSecond: Math.min(10, Math.max(1, input.rateLimitPerSecond || 10)),
    adminApproved: false,
    templateName: input.templateName.trim(),
    templateLanguage: input.templateLanguage || "en",
    templateParameters: input.templateParameters || {},
    audienceFilter: sanitizedFilter,
    status: "DRAFT",
    isImmutable: false,
    targetCount: breakdown.totalMatching,
    eligibleCount: breakdown.eligibleConsented,
    excludedCount: Math.max(0, breakdown.totalMatching - breakdown.eligibleConsented),
    scheduledFor: scheduledDate,
    creationIdempotencyKey: input.creationIdempotencyKey,
    auditLog: [
      {
        action: "CREATED",
        performedBy: input.createdBy,
        timestamp: new Date(),
        details: `Campaign draft created with initial audience preview (${breakdown.eligibleConsented} eligible, ${breakdown.totalMatching} total matching).`,
      },
    ],
    createdBy: new mongoose.Types.ObjectId(input.createdBy),
  });

  return { campaign, breakdown, isExisting: false };
}

/**
 * Updates an existing campaign draft.
 * IMMUTABILITY RULE: Cannot modify a campaign that is already immutable or not in DRAFT status.
 */
export async function updateCampaignDraft(
  campaignId: string,
  input: UpdateCampaignInput
): Promise<{
  campaign: IWhatsAppCampaignDocument;
  breakdown: SegmentationBreakdown;
}> {
  await connectToDatabase();

  const campaign = await WhatsAppCampaign.findById(campaignId);
  if (!campaign) {
    throw new Error("Campaign not found.");
  }

  if (campaign.isImmutable || campaign.status !== "DRAFT") {
    throw new Error(
      `Campaign cannot be edited. Status is '${campaign.status}' and immutability lock is ${campaign.isImmutable}. Only mutable DRAFT campaigns can be updated.`
    );
  }

  if (input.name !== undefined) {
    if (!input.name.trim()) throw new Error("Campaign name cannot be empty.");
    campaign.name = input.name.trim();
  }

  if (input.description !== undefined) {
    campaign.description = input.description?.trim();
  }
  if (input.offerTitle !== undefined) campaign.offerTitle = input.offerTitle?.trim();
  if (input.offerDescription !== undefined) campaign.offerDescription = input.offerDescription?.trim();
  if (input.messageContent !== undefined) campaign.messageContent = input.messageContent?.trim();
  if (input.campaignStartDate !== undefined) {
    campaign.campaignStartDate = input.campaignStartDate ? new Date(input.campaignStartDate) : undefined;
  }
  if (input.campaignEndDate !== undefined) {
    campaign.campaignEndDate = input.campaignEndDate ? new Date(input.campaignEndDate) : undefined;
  }
  if (input.audienceMode !== undefined) campaign.audienceMode = input.audienceMode;
  if (input.rateLimitPerSecond !== undefined) {
    campaign.rateLimitPerSecond = Math.min(10, Math.max(1, input.rateLimitPerSecond));
  }

  const newTemplate = input.templateName || campaign.templateName;
  const newParams = input.templateParameters !== undefined ? input.templateParameters : campaign.templateParameters;
  validateCampaignTemplate(newTemplate, newParams);

  campaign.templateName = newTemplate;
  campaign.templateParameters = newParams;
  if (input.templateLanguage) {
    campaign.templateLanguage = input.templateLanguage;
  }

  if (input.audienceFilter !== undefined) {
    let effectiveFilter: IAudienceFilter = {};
    if (input.audienceFilter.segmentId) {
      const savedSegment = await SavedAudienceSegment.findById(input.audienceFilter.segmentId);
      if (!savedSegment) {
        throw new Error(`Saved audience segment '${input.audienceFilter.segmentId}' not found.`);
      }
      effectiveFilter = {
        ...savedSegment.criteria,
        segmentId: savedSegment._id.toString(),
      };
    } else {
      effectiveFilter = input.audienceFilter;
    }
    campaign.audienceFilter = validateAndSanitizeAudienceFilter(effectiveFilter);
  }

  if (input.scheduledFor !== undefined) {
    if (input.scheduledFor === null) {
      campaign.scheduledFor = undefined;
    } else {
      const parsed = new Date(input.scheduledFor);
      if (isNaN(parsed.getTime())) throw new Error("Invalid scheduledFor datetime format.");
      if (parsed <= new Date()) throw new Error("scheduledFor datetime must be in the future.");
      campaign.scheduledFor = parsed;
    }
  }

  // Recalculate preview metrics
  const breakdown = await calculateAudienceBreakdown(campaign.audienceFilter || {});
  campaign.targetCount = breakdown.totalMatching;
  campaign.eligibleCount = breakdown.eligibleConsented;
  campaign.excludedCount = Math.max(0, breakdown.totalMatching - breakdown.eligibleConsented);

  campaign.auditLog.push({
    action: "EDITED",
    performedBy: input.updatedBy,
    timestamp: new Date(),
    details: "Campaign draft settings updated.",
  });

  await campaign.save();
  return { campaign, breakdown };
}

/**
 * Prepares the campaign recipient snapshot.
 *
 * Core Guarantees:
 * 1. Resolves audience at execution time and generates persistent WhatsAppCampaignRecipient records.
 * 2. Locks the campaign (isImmutable = true, status = "SCHEDULED").
 * 3. Prevents duplicate recipients via compound unique index { campaignId: 1, customerId: 1 }.
 * 4. Subsequent changes to SavedAudienceSegment do NOT affect this prepared recipient snapshot.
 * 5. Idempotent: repeated calls on a prepared campaign return the existing snapshot without duplicating.
 */
export async function prepareCampaignSnapshot(
  campaignId: string,
  preparedBy: string
): Promise<{
  campaign: IWhatsAppCampaignDocument;
  recipientCount: number;
  breakdown: SegmentationBreakdown;
  alreadyPrepared: boolean;
}> {
  await connectToDatabase();

  const campaign = await WhatsAppCampaign.findById(campaignId);
  if (!campaign) {
    throw new Error("Campaign not found.");
  }

  // Idempotency: If already immutable and prepared, return current state safely
  if (campaign.isImmutable) {
    const existingCount = await WhatsAppCampaignRecipient.countDocuments({ campaignId: campaign._id });
    const breakdown = await calculateAudienceBreakdown(campaign.audienceFilter || {});
    return {
      campaign,
      recipientCount: existingCount,
      breakdown,
      alreadyPrepared: true,
    };
  }

  if (campaign.status !== "DRAFT") {
    throw new Error(`Only DRAFT campaigns can be prepared for dispatch (Current status: '${campaign.status}').`);
  }

  // 1. Re-validate template and parameters
  validateCampaignTemplate(campaign.templateName, campaign.templateParameters);

  // 2. Resolve audience filter
  let effectiveFilter = campaign.audienceFilter || {};
  if (effectiveFilter.segmentId) {
    // Re-verify segment if referenced
    const savedSegment = await SavedAudienceSegment.findById(effectiveFilter.segmentId);
    if (savedSegment) {
      effectiveFilter = {
        ...savedSegment.criteria,
        segmentId: savedSegment._id.toString(),
      };
    }
  }
  const sanitizedFilter = validateAndSanitizeAudienceFilter(effectiveFilter);

  // 3. Exact audience breakdown
  const breakdown = await calculateAudienceBreakdown(sanitizedFilter);

  // 4. Query dispatchable customers
  // Rules:
  // - Matches base audience criteria
  // - whatsappConsent MUST be CONSENTED
  // - marketingCooldownUntil must not be active at intended dispatch time
  // - Customer status is not ARCHIVED
  const executionTargetTime = campaign.scheduledFor && campaign.scheduledFor > new Date()
    ? campaign.scheduledFor
    : new Date();

  const baseQuery = await resolveExtendedAudienceFilterQuery(sanitizedFilter);
  const eligibleQuery: Record<string, any> = {
    ...baseQuery,
    whatsappConsent: "CONSENTED",
    phone: /^\d{10}$/,
    status: { $nin: ["BLOCKED", "INACTIVE"] },
    $or: [
      { marketingCooldownUntil: { $exists: false } },
      { marketingCooldownUntil: null },
      { marketingCooldownUntil: { $lte: executionTargetTime } },
    ],
  };

  const eligibleCustomers = await Customer.find(eligibleQuery)
    .select("_id name phone")
    .lean();

  let generatedCount = 0;

  // 5. Bulk write persistent recipient records in batches
  for (let i = 0; i < eligibleCustomers.length; i += RECIPIENT_BATCH_SIZE) {
    const chunk = eligibleCustomers.slice(i, i + RECIPIENT_BATCH_SIZE);
    const operations = chunk.map((cust) => ({
      updateOne: {
        filter: {
          campaignId: campaign._id,
          customerId: cust._id,
        },
        update: {
          $setOnInsert: {
            campaignId: campaign._id,
            customerId: cust._id,
            recipientPhone: cust.phone,
            recipientName: cust.name,
            status: "PENDING" as RecipientDeliveryStatus,
            idempotencyKey: `camp_${campaign._id.toString()}_cust_${cust._id.toString()}`,
            attempts: 0,
          },
        },
        upsert: true,
      },
    }));

    const res = await WhatsAppCampaignRecipient.bulkWrite(operations, { ordered: false });
    generatedCount += (res.upsertedCount || res.insertedCount || 0);
  }

  // 6. Final recipient count from database
  const totalSnapshottedRecipients = await WhatsAppCampaignRecipient.countDocuments({
    campaignId: campaign._id,
  });

  // 7. Lock Campaign & Mark as SCHEDULED
  campaign.audienceFilter = sanitizedFilter;
  campaign.targetCount = breakdown.totalMatching;
  campaign.eligibleCount = totalSnapshottedRecipients;
  campaign.excludedCount = Math.max(0, breakdown.totalMatching - totalSnapshottedRecipients);
  campaign.isImmutable = true;
  campaign.status = "SCHEDULED";

  campaign.auditLog.push({
    action: "ACTIVATED",
    performedBy: preparedBy,
    timestamp: new Date(),
    details: `Audience snapshot generated: ${totalSnapshottedRecipients} recipients persisted. Campaign locked and marked SCHEDULED.`,
  });

  await campaign.save();

  return {
    campaign,
    recipientCount: totalSnapshottedRecipients,
    breakdown,
    alreadyPrepared: false,
  };
}

/**
 * Deletes a DRAFT campaign.
 * IMMUTABILITY RULE: Prepared / immutable campaigns cannot be deleted.
 */
export async function deleteCampaignDraft(campaignId: string): Promise<{ deletedId: string }> {
  await connectToDatabase();

  const campaign = await WhatsAppCampaign.findById(campaignId);
  if (!campaign) {
    throw new Error("Campaign not found.");
  }

  if (campaign.isImmutable || campaign.status !== "DRAFT") {
    throw new Error(
      `Cannot delete campaign with status '${campaign.status}' (isImmutable: ${campaign.isImmutable}). Only mutable DRAFT campaigns can be deleted.`
    );
  }

  // Clean up any unlinked draft recipients if any
  await WhatsAppCampaignRecipient.deleteMany({ campaignId: campaign._id });
  await WhatsAppCampaign.deleteOne({ _id: campaign._id });

  return { deletedId: campaign._id.toString() };
}

/**
 * Pauses a SCHEDULED or PROCESSING campaign.
 * Concurrency Safety Architecture:
 * - Uses atomic findOneAndUpdate with status filter to prevent conflicting concurrent transitions.
 * - Releases any unattempted worker locks safely back to PENDING.
 * - Rejects terminal states (COMPLETED, CANCELLED).
 */
export async function pauseCampaign(
  campaignId: string,
  performedBy: string,
  reason?: string
): Promise<IWhatsAppCampaignDocument> {
  await connectToDatabase();

  const campaign = await WhatsAppCampaign.findById(campaignId);
  if (!campaign) {
    throw new Error("Campaign not found.");
  }

  if (campaign.status === "COMPLETED" || campaign.status === "CANCELLED") {
    throw new Error(`Cannot pause campaign in terminal state '${campaign.status}'.`);
  }

  if (campaign.status === "PAUSED") {
    throw new Error("Campaign is already paused.");
  }

  if (campaign.status !== "SCHEDULED" && campaign.status !== "PROCESSING") {
    throw new Error(`Cannot pause campaign with status '${campaign.status}'. Only SCHEDULED or PROCESSING campaigns can be paused.`);
  }

  const previousStatus = campaign.status;
  const updated = await WhatsAppCampaign.findOneAndUpdate(
    {
      _id: campaign._id,
      status: { $in: ["SCHEDULED", "PROCESSING"] },
    },
    {
      $set: {
        status: "PAUSED",
        pausedAt: new Date(),
      },
      $push: {
        auditLog: {
          action: "PAUSED",
          performedBy,
          timestamp: new Date(),
          details: reason || `Campaign paused by ${performedBy}. Previous status: ${previousStatus}. New status: PAUSED.`,
        },
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new Error("Failed to pause campaign: conflicting concurrent lifecycle operation.");
  }

  // DRAIN: Wait for any currently in-flight dispatches (holding activeDispatches lease) to complete.
  // Since status is now PAUSED, no new worker can acquire a dispatch lease.
  const DRAIN_TIMEOUT_MS = 5000;
  const DRAIN_INTERVAL_MS = 50;
  const drainStart = Date.now();
  while (Date.now() - drainStart < DRAIN_TIMEOUT_MS) {
    const activeCheck = await WhatsAppCampaign.findById(campaign._id).select("activeDispatches");
    if (!activeCheck || (activeCheck.activeDispatches || 0) <= 0) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, DRAIN_INTERVAL_MS));
  }

  // Release any unattempted worker locks back to PENDING so unattempted recipients are not stuck or skipped
  await WhatsAppCampaignRecipient.updateMany(
    {
      campaignId: campaign._id,
      status: "PROCESSING",
      attempts: 0,
    },
    {
      $set: {
        status: "PENDING",
        lockedAt: null,
        lockedBy: null,
      },
    }
  );

  return updated;
}

/**
 * Resumes a PAUSED campaign.
 * Concurrency Safety Architecture:
 * - Atomic conditional update requires status === 'PAUSED'.
 * - Resets errorThresholdHit so watchdog-halted campaigns can process again.
 * - Does not alter, delete, or duplicate recipients.
 * - Terminal states (COMPLETED, CANCELLED) are strictly rejected.
 */
export async function resumeCampaign(
  campaignId: string,
  performedBy: string
): Promise<IWhatsAppCampaignDocument> {
  await connectToDatabase();

  const campaign = await WhatsAppCampaign.findById(campaignId);
  if (!campaign) {
    throw new Error("Campaign not found.");
  }

  if (campaign.status === "COMPLETED" || campaign.status === "CANCELLED") {
    throw new Error(`Cannot resume campaign in terminal state '${campaign.status}'.`);
  }

  if (campaign.status !== "PAUSED") {
    throw new Error(`Only PAUSED campaigns can be resumed. Current status: '${campaign.status}'.`);
  }

  const updated = await WhatsAppCampaign.findOneAndUpdate(
    {
      _id: campaign._id,
      status: "PAUSED",
    },
    {
      $set: {
        status: "PROCESSING",
        pausedAt: null,
        errorThresholdHit: false,
        activeDispatches: 0,
      },
      $push: {
        auditLog: {
          action: "RESUMED",
          performedBy,
          timestamp: new Date(),
          details: `Campaign resumed by ${performedBy}. Previous status: PAUSED. New status: PROCESSING.`,
        },
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new Error("Failed to resume campaign: conflicting concurrent lifecycle operation.");
  }

  return updated;
}

/**
 * Cancels a campaign.
 * Concurrency Safety Architecture:
 * - Atomic conditional update allows cancellation from DRAFT, SCHEDULED, PROCESSING, or PAUSED.
 * - Terminal state: Once CANCELLED, campaign cannot be resumed or modified.
 * - Releases unattempted worker locks.
 * - Preserves all dispatch-attempted and ambiguous records for reconciliation.
 * - Never deletes recipient records or reverses recorded customer cooldowns.
 */
export async function cancelCampaign(
  campaignId: string,
  performedBy: string,
  reason?: string
): Promise<IWhatsAppCampaignDocument> {
  await connectToDatabase();

  const campaign = await WhatsAppCampaign.findById(campaignId);
  if (!campaign) {
    throw new Error("Campaign not found.");
  }

  if (campaign.status === "COMPLETED" || campaign.status === "CANCELLED") {
    throw new Error(`Cannot cancel campaign in terminal state '${campaign.status}'.`);
  }

  const previousStatus = campaign.status;
  const updated = await WhatsAppCampaign.findOneAndUpdate(
    {
      _id: campaign._id,
      status: { $in: ["DRAFT", "SCHEDULED", "PROCESSING", "PAUSED"] },
    },
    {
      $set: {
        status: "CANCELLED",
      },
      $push: {
        auditLog: {
          action: "CANCELLED",
          performedBy,
          timestamp: new Date(),
          details: reason || `Campaign cancelled by ${performedBy}. Previous status: ${previousStatus}. New status: CANCELLED.`,
        },
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new Error("Failed to cancel campaign: conflicting concurrent lifecycle operation.");
  }

  // DRAIN: Wait for any currently in-flight dispatches (holding activeDispatches lease) to complete.
  // Since status is now CANCELLED, no new worker can acquire a dispatch lease.
  const DRAIN_TIMEOUT_MS = 5000;
  const DRAIN_INTERVAL_MS = 50;
  const drainStart = Date.now();
  while (Date.now() - drainStart < DRAIN_TIMEOUT_MS) {
    const activeCheck = await WhatsAppCampaign.findById(campaign._id).select("activeDispatches");
    if (!activeCheck || (activeCheck.activeDispatches || 0) <= 0) {
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, DRAIN_INTERVAL_MS));
  }

  // Release any unattempted worker locks safely
  await WhatsAppCampaignRecipient.updateMany(
    {
      campaignId: campaign._id,
      status: "PROCESSING",
      attempts: 0,
    },
    {
      $set: {
        status: "PENDING",
        lockedAt: null,
        lockedBy: null,
      },
    }
  );

  return updated;
}

/**
 * Failure-Rate Watchdog:
 * Evaluates campaign failure rate: failedCount / (sentCount + failedCount) > 5% after >= 20 actual dispatch attempts.
 *
 * Strict Rules:
 * - Aggregates ground-truth recipient documents from WhatsAppCampaignRecipient to ensure immunity to counter skew.
 * - Evaluates ONLY after at least 20 actual dispatch attempts (sentCount + failedCount >= 20).
 * - SKIPPED and RECONCILIATION_REQUIRED recipients are NEVER counted in the denominator or as failures.
 * - Uses atomic findOneAndUpdate with errorThresholdHit: { $ne: true } to guarantee exactly-once watchdog pause
 *   even under high-concurrency competing worker dispatches.
 */
export async function evaluateCampaignFailureWatchdog(
  campaignId: string | mongoose.Types.ObjectId
): Promise<{ triggered: boolean; failureRate?: number; totalAttempts?: number; campaign?: IWhatsAppCampaignDocument | null }> {
  await connectToDatabase();

  const cId = typeof campaignId === "string" ? new mongoose.Types.ObjectId(campaignId) : campaignId;
  const campaign = await WhatsAppCampaign.findById(cId);
  if (!campaign || campaign.status !== "PROCESSING" || campaign.errorThresholdHit) {
    return { triggered: false };
  }

  // Aggregate ground truth recipient outcomes from WhatsAppCampaignRecipient
  // Covered index scan using compound index { campaignId: 1, status: 1 }
  const stats = await WhatsAppCampaignRecipient.aggregate([
    { $match: { campaignId: cId } },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);

  let sent = 0;
  let failed = 0;

  if (stats.length > 0) {
    const countByStatus: Record<string, number> = {};
    for (const s of stats) {
      countByStatus[s._id] = s.count;
    }
    // Strictly actual unique outcomes:
    // sent: count in SENT, DELIVERED, READ
    sent = (countByStatus["SENT"] || 0) + (countByStatus["DELIVERED"] || 0) + (countByStatus["READ"] || 0);
    // failed: count in FAILED
    failed = countByStatus["FAILED"] || 0;
  } else {
    // Fallback to campaign counters if individual recipient documents are not persisted (e.g. unit mocks)
    sent = campaign.sentCount || 0;
    failed = campaign.failedCount || 0;
  }

  // SKIPPED and RECONCILIATION_REQUIRED are strictly excluded from the watchdog denominator
  const totalAttempts = sent + failed;

  if (totalAttempts < 20) {
    return { triggered: false, totalAttempts };
  }

  const failureRate = failed / totalAttempts;
  if (failureRate <= 0.05) {
    return { triggered: false, failureRate, totalAttempts };
  }

  // Failure rate exceeded 5% after >= 20 attempts!
  // Concurrency Architecture: Atomic conditional update with errorThresholdHit: { $ne: true }
  // guarantees exactly-once watchdog pause even if multiple concurrent workers evaluate simultaneously.
  const updated = await WhatsAppCampaign.findOneAndUpdate(
    {
      _id: campaign._id,
      status: "PROCESSING",
      errorThresholdHit: { $ne: true },
    },
    {
      $set: {
        status: "PAUSED",
        pausedAt: new Date(),
        errorThresholdHit: true,
        lastError: `Automatic watchdog halt: failure rate ${(failureRate * 100).toFixed(2)}% (${failed}/${totalAttempts} attempts) exceeded 5% threshold after ${totalAttempts} attempts.`,
      },
      $push: {
        auditLog: {
          action: "AUTO_HALTED",
          performedBy: "FAILURE_WATCHDOG",
          timestamp: new Date(),
          details: `Automatic watchdog halt triggered: failure rate ${(failureRate * 100).toFixed(2)}% (${failed} failed out of ${totalAttempts} attempts) exceeded 5% threshold. Status transitioned from PROCESSING to PAUSED.`,
        },
      },
    },
    { new: true }
  );

  if (updated) {
    // Release any unattempted worker locks safely back to PENDING
    await WhatsAppCampaignRecipient.updateMany(
      {
        campaignId: campaign._id,
        status: "PROCESSING",
        attempts: 0,
      },
      {
        $set: {
          status: "PENDING",
          lockedAt: null,
          lockedBy: null,
        },
      }
    );
    return { triggered: true, failureRate, totalAttempts, campaign: updated };
  }

  return { triggered: false, failureRate, totalAttempts };
}

/**
 * Reconciles campaign counters against actual recipient records in WhatsAppCampaignRecipient.
 * Concurrency Safety Architecture:
 * - Aggregates ground truth directly from persisted recipient documents.
 * - Updates campaign counter fields atomically.
 * - Idempotent and safe to run at any time.
 */
export async function reconcileCampaignCounters(
  campaignId: string | mongoose.Types.ObjectId
): Promise<{
  sentCount: number;
  failedCount: number;
  deliveredCount: number;
  readCount: number;
  skippedCount: number;
  reconciliationRequiredCount: number;
  pendingCount: number;
  processingCount: number;
}> {
  await connectToDatabase();

  const cId = typeof campaignId === "string" ? new mongoose.Types.ObjectId(campaignId) : campaignId;
  const stats = await WhatsAppCampaignRecipient.aggregate([
    { $match: { campaignId: cId } },
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);

  const map: Record<string, number> = {};
  for (const s of stats) {
    map[s._id] = s.count;
  }

  const sentCount = (map["SENT"] || 0) + (map["DELIVERED"] || 0) + (map["READ"] || 0);
  const failedCount = map["FAILED"] || 0;
  const deliveredCount = (map["DELIVERED"] || 0) + (map["READ"] || 0);
  const readCount = map["READ"] || 0;
  const skippedCount = map["SKIPPED"] || 0;
  const reconciliationRequiredCount = map["RECONCILIATION_REQUIRED"] || 0;
  const pendingCount = map["PENDING"] || 0;
  const processingCount = map["PROCESSING"] || 0;

  await WhatsAppCampaign.updateOne(
    { _id: cId },
    {
      $set: {
        sentCount,
        failedCount,
        deliveredCount,
        readCount,
        reconciliationRequiredCount,
      },
    }
  );

  return {
    sentCount,
    failedCount,
    deliveredCount,
    readCount,
    skippedCount,
    reconciliationRequiredCount,
    pendingCount,
    processingCount,
  };
}

/**
 * Enforces mandatory final admin confirmation before a campaign can be locked & scheduled.
 */
export async function approveAndPrepareCampaign(input: {
  campaignId: string;
  approvedBy: string;
  confirmApproval: boolean;
  approvalNote?: string;
  launchNow?: boolean;
}) {
  if (!getFeatureConfig().whatsappCampaignsEnabled) {
    throw new Error("WhatsApp campaigns are disabled by configuration.");
  }

  if (!input.confirmApproval) {
    throw new Error(
      "ADMIN_CONFIRMATION_REQUIRED: Explicit final admin confirmation (confirmApproval=true) is mandatory before launching a WhatsApp campaign."
    );
  }

  await connectToDatabase();
  const campaign = await WhatsAppCampaign.findById(input.campaignId);
  if (!campaign) {
    throw new Error("Campaign not found.");
  }

  if (!campaign.adminApproved) {
    campaign.adminApproved = true;
    campaign.approvedBy = input.approvedBy;
    campaign.approvedAt = new Date();
    if (input.approvalNote) campaign.approvalNote = input.approvalNote.trim();
    if (input.launchNow) {
      campaign.scheduledFor = undefined;
    }
    campaign.auditLog.push({
      action: "APPROVED",
      performedBy: input.approvedBy,
      timestamp: new Date(),
      details: input.approvalNote?.trim() || "Admin confirmed consent summary and approved campaign.",
    });
    await campaign.save();
  }

  return prepareCampaignSnapshot(input.campaignId, input.approvedBy);
}

/**
 * Computes full analytics for a campaign directly from ground-truth recipients + logs.
 */
export async function getCampaignAnalytics(campaignId: string) {
  await connectToDatabase();
  const campaign = await WhatsAppCampaign.findById(campaignId).lean();
  if (!campaign) {
    throw new Error("Campaign not found.");
  }

  const counts = await reconcileCampaignCounters(campaign._id);
  const totalRecipients =
    counts.sentCount +
    counts.failedCount +
    counts.skippedCount +
    counts.reconciliationRequiredCount +
    counts.pendingCount +
    counts.processingCount;

  const deliveryRate =
    counts.sentCount > 0 ? Math.round((counts.deliveredCount / counts.sentCount) * 1000) / 10 : 0;
  const readRate =
    counts.deliveredCount > 0
      ? Math.round((counts.readCount / counts.deliveredCount) * 1000) / 10
      : 0;
  const failureRate =
    counts.sentCount + counts.failedCount > 0
      ? Math.round((counts.failedCount / (counts.sentCount + counts.failedCount)) * 1000) / 10
      : 0;

  return {
    campaignId: campaign._id.toString(),
    name: campaign.name,
    status: campaign.status,
    audienceMode: campaign.audienceMode || "CUSTOM",
    adminApproved: Boolean(campaign.adminApproved),
    approvedAt: campaign.approvedAt ? new Date(campaign.approvedAt).toISOString() : null,
    targetCount: campaign.targetCount || 0,
    eligibleCount: campaign.eligibleCount || 0,
    excludedCount: campaign.excludedCount || 0,
    totalRecipients,
    ...counts,
    deliveryRate,
    readRate,
    failureRate,
    auditLog: campaign.auditLog || [],
  };
}
