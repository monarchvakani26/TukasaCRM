import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import {
  RetentionRule,
  IRetentionRuleDocument,
} from "@/lib/db/models/RetentionRule";
import { RetentionRuleType } from "@/types/models";
import { validateCampaignTemplate } from "@/lib/campaigns/campaign-service";

/**
 * 5 Canonical Default Retention Rules for Tukasa Salon Solan.
 * Built with pre-validated WhatsApp templates:
 * - service_reminder_retention (30, 45, 60-day touchups)
 * - birthday_greeting (birthday reward)
 * - reengagement_vip (90-day win-back)
 */
export const DEFAULT_RETENTION_RULES: Array<{
  name: string;
  type: RetentionRuleType;
  intervalDays: number;
  templateName: string;
  templateParameters: Record<string, string>;
  isActive: boolean;
  cooldownDays: number;
  executionTimeIST: string;
}> = [
  {
    name: "30-Day Service Touch-Up Reminder",
    type: "SERVICE_REMINDER_30",
    intervalDays: 30,
    templateName: "service_reminder_retention",
    templateParameters: {
      serviceName: "Salon Service",
      daysSinceVisit: "30",
      offerText: "Enjoy 10% off your touch-up session this week!",
    },
    isActive: true,
    cooldownDays: 14,
    executionTimeIST: "09:30",
  },
  {
    name: "45-Day Routine Refresh Reminder",
    type: "SERVICE_REMINDER_45",
    intervalDays: 45,
    templateName: "service_reminder_retention",
    templateParameters: {
      serviceName: "Salon Treatment",
      daysSinceVisit: "45",
      offerText: "Complimentary deep conditioning treatment with your booking!",
    },
    isActive: true,
    cooldownDays: 14,
    executionTimeIST: "09:30",
  },
  {
    name: "60-Day Rejuvenation Reminder",
    type: "SERVICE_REMINDER_60",
    intervalDays: 60,
    templateName: "service_reminder_retention",
    templateParameters: {
      serviceName: "Luxury Treatment",
      daysSinceVisit: "60",
      offerText: "Enjoy 15% off your rejuvenation visit!",
    },
    isActive: true,
    cooldownDays: 14,
    executionTimeIST: "09:30",
  },
  {
    name: "Birthday Celebration Greeting",
    type: "BIRTHDAY_GREETING",
    intervalDays: 0,
    templateName: "birthday_greeting",
    templateParameters: {
      specialGiftText: "Complimentary haircut & 20% off all styling products",
      validMonth: "your birthday month",
    },
    isActive: true,
    cooldownDays: 30,
    executionTimeIST: "09:30",
  },
  {
    name: "90-Day VIP Win-Back Campaign",
    type: "INACTIVE_WINBACK_90",
    intervalDays: 90,
    templateName: "reengagement_vip",
    templateParameters: {
      vipRewardText: "Exclusive VIP 25% savings on any styling or spa service",
      expiryDate: "within 14 days",
    },
    isActive: true,
    cooldownDays: 30,
    executionTimeIST: "09:30",
  },
];

/**
 * Computes the next execution timestamp in UTC for a given 24-hr IST time string ("HH:mm").
 * Asia/Kolkata is UTC+05:30.
 */
export function computeNextRunTime(
  executionTimeIST = "09:30",
  fromDate = new Date()
): Date {
  const [hours, minutes] = executionTimeIST.split(":").map(Number);

  // UTC offset for IST is +5.5 hours (+330 minutes)
  const istOffsetMs = 330 * 60 * 1000;
  const currentIstTime = new Date(fromDate.getTime() + istOffsetMs);

  // Build target time today in IST
  const targetIstToday = new Date(currentIstTime);
  targetIstToday.setUTCHours(hours, minutes, 0, 0);

  let nextIstTime = targetIstToday;
  if (currentIstTime.getTime() >= targetIstToday.getTime()) {
    // Already passed today in IST; schedule for tomorrow
    nextIstTime = new Date(targetIstToday.getTime() + 24 * 60 * 60 * 1000);
  }

  // Convert IST back to UTC
  return new Date(nextIstTime.getTime() - istOffsetMs);
}

/**
 * Formats a Date to "YYYY-MM-DD" in Asia/Kolkata timezone.
 */
export function getKolkataDateString(date = new Date()): string {
  const istOffsetMs = 330 * 60 * 1000;
  const istDate = new Date(date.getTime() + istOffsetMs);
  return istDate.toISOString().slice(0, 10);
}

/**
 * Seeds default retention rules safely and idempotently.
 * INVIOLABILITY RULE: Existing owner configurations are NEVER overwritten.
 */
export async function seedDefaultRetentionRules(): Promise<{
  seededCount: number;
  existingCount: number;
}> {
  await connectToDatabase();

  let seededCount = 0;
  let existingCount = 0;

  for (const def of DEFAULT_RETENTION_RULES) {
    const existing = await RetentionRule.findOne({ type: def.type });
    if (!existing) {
      await RetentionRule.create({
        ...def,
        nextRunAt: computeNextRunTime(def.executionTimeIST),
        executionHistory: [],
        totalTriggeredCount: 0,
        totalSentCount: 0,
      });
      seededCount++;
    } else {
      existingCount++;
    }
  }

  return { seededCount, existingCount };
}

/**
 * Retrieves all retention rules with populated status and computed next run times.
 */
export async function listRetentionRules(): Promise<IRetentionRuleDocument[]> {
  await connectToDatabase();

  // Auto-seed defaults if collection is empty or missing standard rules
  await seedDefaultRetentionRules();

  const rules = await RetentionRule.find().sort({ intervalDays: 1, createdAt: 1 });

  // Update dynamic nextRunAt on the returned documents
  for (const rule of rules) {
    rule.nextRunAt = computeNextRunTime(rule.executionTimeIST || "09:30");
  }

  return rules;
}

/**
 * Retrieves a single retention rule by ID with execution history.
 */
export async function getRetentionRuleById(
  ruleId: string
): Promise<IRetentionRuleDocument | null> {
  await connectToDatabase();

  const rule = await RetentionRule.findById(ruleId);
  if (!rule) return null;

  rule.nextRunAt = computeNextRunTime(rule.executionTimeIST || "09:30");
  return rule;
}

/**
 * Updates a retention rule's configuration or toggles its active state.
 * OWNER-only operation.
 */
export async function updateRetentionRule(
  ruleId: string,
  updates: {
    name?: string;
    isActive?: boolean;
    templateName?: string;
    templateParameters?: Record<string, string>;
    cooldownDays?: number;
    executionTimeIST?: string;
  }
): Promise<IRetentionRuleDocument> {
  await connectToDatabase();

  const rule = await RetentionRule.findById(ruleId);
  if (!rule) {
    throw new Error("Retention rule not found.");
  }

  // 1. Validate Cooldown Days Policy
  if (updates.cooldownDays !== undefined) {
    if (updates.cooldownDays < 7) {
      throw new Error(
        "Cooldown days cannot be less than the global 7-day marketing cooldown."
      );
    }
    rule.cooldownDays = updates.cooldownDays;
  }

  // 2. Validate Template & Parameters
  if (updates.templateName || updates.templateParameters) {
    const effectiveTemplate = updates.templateName || rule.templateName;
    const effectiveParams = updates.templateParameters || rule.templateParameters;
    validateCampaignTemplate(effectiveTemplate, effectiveParams);

    rule.templateName = effectiveTemplate;
    rule.templateParameters = effectiveParams;
  }

  // 3. Validate Execution Time (HH:mm in 24-hr format)
  if (updates.executionTimeIST !== undefined) {
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(updates.executionTimeIST)) {
      throw new Error("Execution time must be in HH:mm 24-hour format (e.g. '09:30').");
    }
    rule.executionTimeIST = updates.executionTimeIST;
    rule.nextRunAt = computeNextRunTime(updates.executionTimeIST);
  }

  if (updates.name !== undefined) {
    rule.name = updates.name.trim();
  }

  if (updates.isActive !== undefined) {
    rule.isActive = updates.isActive;
  }

  await rule.save();
  return rule;
}
