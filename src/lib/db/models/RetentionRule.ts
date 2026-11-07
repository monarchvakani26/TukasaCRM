import mongoose, { Schema, Model, Document } from "mongoose";
import { RetentionRuleType } from "@/types/models";

export interface IRetentionExecutionHistoryItem {
  executionDate: string; // "YYYY-MM-DD"
  executedAt: Date;
  campaignId?: mongoose.Types.ObjectId;
  campaignName?: string;
  eligibleCount: number;
  excludedCount: number;
  queuedCount: number;
  failedCount: number;
  status: "SUCCESS" | "NO_ELIGIBLE_CUSTOMERS" | "FAILED" | "SKIPPED_ALREADY_EXECUTED";
  error?: string;
}

export interface IRetentionRuleDocument extends Document {
  name: string;
  type: RetentionRuleType;
  serviceCategory?: string;
  intervalDays: number;
  templateName: string;
  templateParameters: Record<string, string>;
  isActive: boolean;
  cooldownDays: number;
  executionTimeIST: string;
  lastRunAt?: Date;
  nextRunAt?: Date;
  totalTriggeredCount: number;
  totalSentCount: number;
  lastExecutionStats?: {
    eligibleCount: number;
    excludedCount: number;
    queuedCount: number;
    failedCount: number;
    campaignId?: mongoose.Types.ObjectId;
    executedAt: Date;
  };
  executionHistory: IRetentionExecutionHistoryItem[];
  createdAt: Date;
  updatedAt: Date;
}

const RetentionRuleSchema = new Schema<IRetentionRuleDocument>(
  {
    name: {
      type: String,
      required: [true, "Retention rule name is required"],
      trim: true,
      maxlength: [100, "Rule name cannot exceed 100 characters"],
    },
    type: {
      type: String,
      enum: [
        "SERVICE_REMINDER_30",
        "SERVICE_REMINDER_45",
        "SERVICE_REMINDER_60",
        "BIRTHDAY_GREETING",
        "INACTIVE_WINBACK_90",
      ],
      required: [true, "Retention rule type is required"],
    },
    serviceCategory: {
      type: String,
      trim: true,
    },
    intervalDays: {
      type: Number,
      required: [true, "Interval days is required"],
      min: [0, "Interval must be non-negative"],
    },
    templateName: {
      type: String,
      required: [true, "Template name is required"],
      trim: true,
    },
    templateParameters: {
      type: Schema.Types.Mixed,
      default: {},
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    cooldownDays: {
      type: Number,
      default: 14,
      min: [7, "Cooldown days cannot be less than the global 7-day marketing cooldown"],
    },
    executionTimeIST: {
      type: String,
      default: "09:30",
      match: [/^([01]\d|2[0-3]):([0-5]\d)$/, "Execution time must be HH:mm in 24-hour IST format"],
    },
    lastRunAt: {
      type: Date,
    },
    nextRunAt: {
      type: Date,
    },
    lastExecutionStats: {
      eligibleCount: { type: Number, default: 0 },
      excludedCount: { type: Number, default: 0 },
      queuedCount: { type: Number, default: 0 },
      failedCount: { type: Number, default: 0 },
      campaignId: { type: Schema.Types.ObjectId, ref: "WhatsAppCampaign" },
      executedAt: { type: Date },
    },
    executionHistory: [
      {
        executionDate: { type: String, required: true },
        executedAt: { type: Date, required: true },
        campaignId: { type: Schema.Types.ObjectId, ref: "WhatsAppCampaign" },
        campaignName: { type: String },
        eligibleCount: { type: Number, default: 0 },
        excludedCount: { type: Number, default: 0 },
        queuedCount: { type: Number, default: 0 },
        failedCount: { type: Number, default: 0 },
        status: {
          type: String,
          enum: ["SUCCESS", "NO_ELIGIBLE_CUSTOMERS", "FAILED", "SKIPPED_ALREADY_EXECUTED"],
          default: "SUCCESS",
        },
        error: { type: String },
      },
    ],
    totalTriggeredCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalSentCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  }
);

RetentionRuleSchema.index({ isActive: 1, type: 1 });

export const RetentionRule: Model<IRetentionRuleDocument> =
  mongoose.models.RetentionRule ||
  mongoose.model<IRetentionRuleDocument>("RetentionRule", RetentionRuleSchema);

export default RetentionRule;

