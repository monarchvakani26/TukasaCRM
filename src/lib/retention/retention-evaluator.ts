import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { RetentionRule, IRetentionRuleDocument } from "@/lib/db/models/RetentionRule";
import {
  RetentionExecutionClaim,
  IRetentionExecutionClaimDocument,
} from "@/lib/db/models/RetentionExecutionClaim";
import { WhatsAppCampaign } from "@/lib/db/models/WhatsAppCampaign";
import { WhatsAppCampaignRecipient } from "@/lib/db/models/WhatsAppCampaignRecipient";
import { Customer, ICustomerDocument } from "@/lib/db/models/Customer";
import { Appointment } from "@/lib/db/models/Appointment";
import { getKolkataDateString, seedDefaultRetentionRules } from "./retention-service";
import { validateCampaignTemplate } from "@/lib/campaigns/campaign-service";
import { RecipientDeliveryStatus } from "@/types/models";

export interface EvaluatorResult {
  ruleId: string;
  ruleName: string;
  ruleType: string;
  executionDate: string;
  evaluated: boolean;
  skipped: boolean;
  skipReason?: string;
  eligibleCount: number;
  excludedCount: number;
  campaignId?: string;
  campaignCreated: boolean;
  error?: string;
}

export interface DailyRetentionSummary {
  executionDate: string;
  timestamp: string;
  totalRules: number;
  evaluatedRules: number;
  totalEligible: number;
  totalCampaignsCreated: number;
  results: EvaluatorResult[];
}

export const RETENTION_LEASE_DURATION_MS = 5 * 60 * 1000; // 5 minutes lease for crash recovery

/**
 * Checks if a customer matches a return reminder interval (30, 45, 60, or 90 days).
 * Critical Invariant:
 * - Uses completed appointments (status === "COMPLETED") as the sole source of service history.
 * - Customer must have no completed appointment MORE RECENT than the interval.
 * - If customer has returned since, they are strictly ineligible for outdated reminders.
 */
async function evaluateAppointmentHistoryEligibility(
  customerId: mongoose.Types.ObjectId,
  intervalDays: number,
  evalDate: Date,
  evalDateStr: string,
  isWinback90: boolean
): Promise<{ isEligible: boolean; lastCompletedDate?: Date; reason?: string }> {
  // Query customer's latest completed appointment across all time
  const latestCompleted = await Appointment.findOne({
    customerId,
    status: "COMPLETED",
  })
    .sort({ endAt: -1, startAt: -1 })
    .lean();

  if (!latestCompleted) {
    return { isEligible: false, reason: "NO_COMPLETED_APPOINTMENTS" };
  }

  const lastCompletedDate = latestCompleted.endAt || latestCompleted.startAt;
  const apptDateStr = latestCompleted.date || getKolkataDateString(lastCompletedDate);

  // Calculate day difference using both timestamp and calendar date difference
  const msDiff = evalDate.getTime() - lastCompletedDate.getTime();
  const timestampDaysDiff = Math.floor(msDiff / (24 * 60 * 60 * 1000));

  const evalDateMidnight = new Date(evalDateStr).getTime();
  const apptDateMidnight = new Date(apptDateStr).getTime();
  const calendarDaysDiff = Math.round((evalDateMidnight - apptDateMidnight) / (24 * 60 * 60 * 1000));

  if (isWinback90) {
    // 90-day win-back: customer has not returned for >= 90 days
    if (calendarDaysDiff >= 90 || timestampDaysDiff >= 90) {
      return { isEligible: true, lastCompletedDate };
    }
    return {
      isEligible: false,
      reason: `Customer last visit was only ${Math.max(calendarDaysDiff, timestampDaysDiff)} days ago (< 90 days)`,
    };
  }

  // Exact return reminders (30, 45, 60 days):
  // Must match interval exactly (by calendar day or 24-hr elapsed window)
  if (calendarDaysDiff === intervalDays || timestampDaysDiff === intervalDays) {
    return { isEligible: true, lastCompletedDate };
  }

  return {
    isEligible: false,
    reason: `Last visit was ${Math.max(calendarDaysDiff, timestampDaysDiff)} days ago (Target: ${intervalDays} days)`,
  };
}

/**
 * Evaluates a single RetentionRule for a specific date.
 * Ensures strict concurrency safety via atomic RetentionExecutionClaim:
 * Exactly one cron worker can claim and execute a rule per date.
 */
export async function evaluateSingleRetentionRule(
  rule: IRetentionRuleDocument,
  options?: {
    evalDate?: Date;
    workerId?: string;
    ownerId?: string;
    force?: boolean;
  }
): Promise<EvaluatorResult> {
  const evalDate = options?.evalDate || new Date();
  const dateStr = getKolkataDateString(evalDate);
  const workerId =
    options?.workerId ||
    `evaluator_${process.pid || "cron"}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const result: EvaluatorResult = {
    ruleId: rule._id.toString(),
    ruleName: rule.name,
    ruleType: rule.type,
    executionDate: dateStr,
    evaluated: false,
    skipped: false,
    eligibleCount: 0,
    excludedCount: 0,
    campaignCreated: false,
  };

  // 1. Check if Rule is Active
  if (!rule.isActive && !options?.force) {
    result.skipped = true;
    result.skipReason = "RULE_INACTIVE";
    return result;
  }

  // 2. Validate Template & Parameters
  validateCampaignTemplate(rule.templateName, rule.templateParameters);

  // 3. Concurrency Safety: Atomic Claim via RetentionExecutionClaim with Lease & Crash Recovery
  // Compound unique index { ruleId: 1, executionDate: 1 } guarantees exactly-once execution per day
  // Lease expiration enables safe recovery if worker crashes mid-flight without risking duplicates.
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + RETENTION_LEASE_DURATION_MS);
  let claim: IRetentionExecutionClaimDocument | null = null;

  try {
    claim = await RetentionExecutionClaim.create({
      ruleId: rule._id,
      ruleType: rule.type,
      executionDate: dateStr,
      claimedAt: now,
      claimedBy: workerId,
      leaseExpiresAt,
      attempts: 1,
      status: "CLAIMED",
    });
  } catch (claimErr: any) {
    if (claimErr.code === 11000) {
      // Claim record already exists for this rule on this date.
      // Inspect existing claim to determine if safe recovery is needed or if skipped.
      const existingClaim = await RetentionExecutionClaim.findOne({
        ruleId: rule._id,
        executionDate: dateStr,
      });

      if (!existingClaim) {
        result.skipped = true;
        result.skipReason = `CLAIM_CONFLICT_RETRY_NEEDED`;
        return result;
      }

      // Case A: Rule was already completed for today
      if (existingClaim.status === "COMPLETED") {
        result.skipped = true;
        result.skipReason = `ALREADY_EXECUTED_FOR_DATE_${dateStr}`;
        if (existingClaim.campaignId) {
          result.campaignId = existingClaim.campaignId.toString();
        }
        return result;
      }

      // Case B: Rule is actively claimed and lease has NOT expired yet
      const isLeaseActive =
        existingClaim.status === "CLAIMED" &&
        existingClaim.leaseExpiresAt &&
        existingClaim.leaseExpiresAt.getTime() > Date.now();

      if (isLeaseActive) {
        result.skipped = true;
        result.skipReason = `ACTIVE_LEASE_HELD_BY_${existingClaim.claimedBy}`;
        return result;
      }

      // Case C: Evaluator crash recovery / failed run reclamation
      // The claim is FAILED or CLAIMED with an expired lease (prior worker crashed or timed out)
      const reclaimedClaim = await RetentionExecutionClaim.findOneAndUpdate(
        {
          _id: existingClaim._id,
          status: { $in: ["CLAIMED", "FAILED"] },
          $or: [
            { leaseExpiresAt: { $lte: new Date() } },
            { status: "FAILED" },
            { leaseExpiresAt: { $exists: false } },
          ],
        },
        {
          $set: {
            claimedBy: workerId,
            claimedAt: new Date(),
            leaseExpiresAt: new Date(Date.now() + RETENTION_LEASE_DURATION_MS),
            status: "CLAIMED",
            error: undefined,
          },
          $inc: { attempts: 1 },
        },
        { new: true }
      );

      if (!reclaimedClaim) {
        // Lost race to another worker or prior worker just completed
        result.skipped = true;
        result.skipReason = `ALREADY_EXECUTED_FOR_DATE_${dateStr}`;
        return result;
      }

      claim = reclaimedClaim;
    } else {
      throw claimErr;
    }
  }

  if (!claim) {
    result.skipped = true;
    result.skipReason = `FAILED_TO_ACQUIRE_CLAIM`;
    return result;
  }

  try {
    // 4. Base Customer Query: STRICT MARKETING ELIGIBILITY
    // Rules:
    // - whatsappConsent MUST be CONSENTED
    // - status MUST NOT be BLOCKED or INACTIVE (or archived)
    // - marketingCooldownUntil MUST NOT be active
    const candidateCustomers: ICustomerDocument[] = await Customer.find({
      whatsappConsent: "CONSENTED",
      status: { $nin: ["BLOCKED", "INACTIVE"] },
      $or: [
        { marketingCooldownUntil: { $exists: false } },
        { marketingCooldownUntil: null },
        { marketingCooldownUntil: { $lte: evalDate } },
      ],
    });

    const eligibleCustomers: ICustomerDocument[] = [];
    const customerAppointmentMap = new Map<string, Date>();

    // 5. Evaluate Rule-Specific Eligibility
    if (rule.type === "BIRTHDAY_GREETING") {
      // Birthday Greeting Evaluation
      // Extract today's month and day in Asia/Kolkata
      const istOffsetMs = 330 * 60 * 1000;
      const istDate = new Date(evalDate.getTime() + istOffsetMs);
      const currentMonth = istDate.getUTCMonth() + 1; // 1-12
      const currentDay = istDate.getUTCDate(); // 1-31
      const currentYear = istDate.getUTCFullYear();

      for (const cust of candidateCustomers) {
        // Check birthday match
        const bDay = cust.birthday?.day || (cust.birthdayDate ? new Date(cust.birthdayDate.getTime() + istOffsetMs).getUTCDate() : undefined);
        const bMonth = cust.birthday?.month || (cust.birthdayDate ? new Date(cust.birthdayDate.getTime() + istOffsetMs).getUTCMonth() + 1 : undefined);

        if (bDay === currentDay && bMonth === currentMonth) {
          // Inviolability check: Customer must NOT have already received a birthday greeting in current year
          if (cust.lastBirthdayCampaignYear === currentYear) {
            result.excludedCount++;
            continue;
          }
          eligibleCustomers.push(cust);
        } else {
          result.excludedCount++;
        }
      }
    } else {
      // Service Return Reminders (30, 45, 60, 90 days)
      const isWinback90 = rule.type === "INACTIVE_WINBACK_90";
      const intervalDays = rule.intervalDays;

      for (const cust of candidateCustomers) {
        const evalHistory = await evaluateAppointmentHistoryEligibility(
          cust._id as mongoose.Types.ObjectId,
          intervalDays,
          evalDate,
          dateStr,
          isWinback90
        );

        if (!evalHistory.isEligible || !evalHistory.lastCompletedDate) {
          result.excludedCount++;
          continue;
        }

        // Duplicate prevention: Did customer already receive this reminder for this specific completed appointment?
        const lastSentDate = cust.retentionHistory?.get(rule.type);
        if (
          lastSentDate &&
          Math.abs(lastSentDate.getTime() - evalHistory.lastCompletedDate.getTime()) < 60000
        ) {
          // Already reminded for this visit
          result.excludedCount++;
          continue;
        }

        eligibleCustomers.push(cust);
        customerAppointmentMap.set(cust._id.toString(), evalHistory.lastCompletedDate);
      }
    }

    result.eligibleCount = eligibleCustomers.length;
    result.evaluated = true;

    // 6. If No Eligible Customers: Record Execution History & Complete Claim
    if (eligibleCustomers.length === 0) {
      rule.lastRunAt = evalDate;
      rule.lastExecutionStats = {
        eligibleCount: 0,
        excludedCount: result.excludedCount,
        queuedCount: 0,
        failedCount: 0,
        executedAt: evalDate,
      };

      rule.executionHistory.unshift({
        executionDate: dateStr,
        executedAt: evalDate,
        eligibleCount: 0,
        excludedCount: result.excludedCount,
        queuedCount: 0,
        failedCount: 0,
        status: "NO_ELIGIBLE_CUSTOMERS",
      });

      // Keep last 30 execution history records
      if (rule.executionHistory.length > 30) {
        rule.executionHistory = rule.executionHistory.slice(0, 30);
      }

      await rule.save();

      claim.status = "COMPLETED";
      await claim.save();

      return result;
    }

    // 7. Create Persistent Campaign via Existing Campaign Infrastructure
    // Uses deterministic idempotency key to prevent any duplicate campaign creation
    // If recovering from a crash after campaign creation, reuses existing campaign safely
    const campaignIdempotencyKey = `retention_${rule._id.toString()}_${dateStr}`;
    const defaultOwnerId =
      options?.ownerId || new mongoose.Types.ObjectId("000000000000000000000001");

    let campaign = await WhatsAppCampaign.findOne({
      creationIdempotencyKey: campaignIdempotencyKey,
    });
    let isNewCampaign = false;

    if (!campaign) {
      campaign = await WhatsAppCampaign.create({
        name: `[Retention] ${rule.name} - ${dateStr}`,
        type: "PROMOTIONAL",
        templateName: rule.templateName,
        templateParameters: rule.templateParameters,
        status: "SCHEDULED",
        isImmutable: true,
        scheduledFor: evalDate,
        targetCount: eligibleCustomers.length,
        eligibleCount: eligibleCustomers.length,
        excludedCount: result.excludedCount,
        creationIdempotencyKey: campaignIdempotencyKey,
        createdBy: defaultOwnerId,
        auditLog: [
          {
            action: "ACTIVATED",
            performedBy: "RETENTION_ENGINE",
            timestamp: new Date(),
            details: `Retention automation generated audience snapshot with ${eligibleCustomers.length} eligible recipients.`,
          },
        ],
      });
      isNewCampaign = true;
    }

    // 8. Bulk-Write Persistent Recipient Records with Status PENDING
    const recipientOps = eligibleCustomers.map((cust) => ({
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

    await WhatsAppCampaignRecipient.bulkWrite(recipientOps, { ordered: false });

    // 9. Update Customer Tracking to Guarantee Zero In-Cycle Duplicates
    if (rule.type === "BIRTHDAY_GREETING") {
      const istOffsetMs = 330 * 60 * 1000;
      const currentYear = new Date(evalDate.getTime() + istOffsetMs).getUTCFullYear();
      const eligibleIds = eligibleCustomers.map((c) => c._id);
      await Customer.updateMany(
        { _id: { $in: eligibleIds } },
        { $set: { lastBirthdayCampaignYear: currentYear } }
      );
    } else {
      for (const cust of eligibleCustomers) {
        const apptDate = customerAppointmentMap.get(cust._id.toString());
        if (apptDate) {
          if (!cust.retentionHistory) {
            cust.retentionHistory = new Map();
          }
          cust.retentionHistory.set(rule.type, apptDate);
          await cust.save();
        }
      }
    }

    // 10. Update Rule Stats & Execution History
    rule.lastRunAt = evalDate;
    if (isNewCampaign) {
      rule.totalTriggeredCount += eligibleCustomers.length;
    }
    rule.lastExecutionStats = {
      eligibleCount: eligibleCustomers.length,
      excludedCount: result.excludedCount,
      queuedCount: eligibleCustomers.length,
      failedCount: 0,
      campaignId: campaign._id as mongoose.Types.ObjectId,
      executedAt: evalDate,
    };

    const existingHistoryIdx = rule.executionHistory.findIndex(
      (h) => h.executionDate === dateStr
    );
    const historyEntry = {
      executionDate: dateStr,
      executedAt: evalDate,
      campaignId: campaign._id as mongoose.Types.ObjectId,
      campaignName: campaign.name,
      eligibleCount: eligibleCustomers.length,
      excludedCount: result.excludedCount,
      queuedCount: eligibleCustomers.length,
      failedCount: 0,
      status: "SUCCESS" as const,
    };

    if (existingHistoryIdx >= 0) {
      rule.executionHistory[existingHistoryIdx] = historyEntry;
    } else {
      rule.executionHistory.unshift(historyEntry);
    }

    if (rule.executionHistory.length > 30) {
      rule.executionHistory = rule.executionHistory.slice(0, 30);
    }

    await rule.save();

    // 11. Complete Atomic Claim
    claim.status = "COMPLETED";
    claim.campaignId = campaign._id as mongoose.Types.ObjectId;
    await claim.save();

    result.campaignId = campaign._id.toString();
    result.campaignCreated = true;
    return result;
  } catch (err: any) {
    if (claim) {
      claim.status = "FAILED";
      claim.error = err.message || "Unknown error during retention evaluation";
      await claim.save();
    }

    result.error = err.message;
    throw err;
  }
}

/**
 * Daily Retention Evaluator:
 * Iterates through all active retention rules and evaluates eligibility.
 * Runs persistently via CRON (at 09:30 Asia/Kolkata) or on-demand.
 */
export async function evaluateRetentionAutomations(options?: {
  evalDate?: Date;
  ruleType?: string;
  force?: boolean;
  workerId?: string;
  ownerId?: string;
}): Promise<DailyRetentionSummary> {
  await connectToDatabase();

  // Ensure default rules exist
  await seedDefaultRetentionRules();

  const evalDate = options?.evalDate || new Date();
  const dateStr = getKolkataDateString(evalDate);
  const workerId =
    options?.workerId ||
    `cron_retention_${process.pid || "eval"}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const ruleFilter: Record<string, any> = {};
  if (!options?.force) {
    ruleFilter.isActive = true;
  }
  if (options?.ruleType) {
    ruleFilter.type = options.ruleType;
  }

  const activeRules = await RetentionRule.find(ruleFilter).sort({ intervalDays: 1 });

  const summary: DailyRetentionSummary = {
    executionDate: dateStr,
    timestamp: evalDate.toISOString(),
    totalRules: activeRules.length,
    evaluatedRules: 0,
    totalEligible: 0,
    totalCampaignsCreated: 0,
    results: [],
  };

  for (const rule of activeRules) {
    const res = await evaluateSingleRetentionRule(rule, {
      evalDate,
      workerId,
      ownerId: options?.ownerId,
      force: options?.force,
    });

    summary.results.push(res);
    if (res.evaluated) {
      summary.evaluatedRules++;
      summary.totalEligible += res.eligibleCount;
      if (res.campaignCreated) {
        summary.totalCampaignsCreated++;
      }
    }
  }

  return summary;
}
