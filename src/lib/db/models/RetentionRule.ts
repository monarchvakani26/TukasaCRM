import mongoose, { Schema, Model, Document } from "mongoose";
import { RetentionRuleType } from "@/types/models";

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
  totalTriggeredCount: number;
  totalSentCount: number;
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
      min: [1, "Interval must be at least 1 day"],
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

