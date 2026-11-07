import mongoose, { Schema, Model, Document } from "mongoose";
import { RetentionRuleType } from "@/types/models";

export interface IRetentionExecutionClaimDocument extends Document {
  ruleId: mongoose.Types.ObjectId;
  ruleType: RetentionRuleType;
  executionDate: string; // "YYYY-MM-DD" in Asia/Kolkata
  claimedAt: Date;
  claimedBy: string; // Worker ID or cron invocation token
  leaseExpiresAt: Date; // Lease expiration timestamp for crash recovery
  attempts: number; // Execution attempt count
  campaignId?: mongoose.Types.ObjectId;
  status: "CLAIMED" | "COMPLETED" | "FAILED";
  error?: string;
  createdAt: Date;
  updatedAt: Date;
}

const RetentionExecutionClaimSchema = new Schema<IRetentionExecutionClaimDocument>(
  {
    ruleId: {
      type: Schema.Types.ObjectId,
      ref: "RetentionRule",
      required: true,
      index: true,
    },
    ruleType: {
      type: String,
      required: true,
    },
    executionDate: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, "executionDate must be YYYY-MM-DD format"],
      index: true,
    },
    claimedAt: {
      type: Date,
      default: Date.now,
    },
    claimedBy: {
      type: String,
      required: true,
    },
    leaseExpiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    attempts: {
      type: Number,
      default: 1,
    },
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "WhatsAppCampaign",
    },
    status: {
      type: String,
      enum: ["CLAIMED", "COMPLETED", "FAILED"],
      default: "CLAIMED",
    },
    error: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

// Compound Unique Index: Strictly guarantees exactly-once execution per rule per date
RetentionExecutionClaimSchema.index(
  { ruleId: 1, executionDate: 1 },
  { unique: true }
);

export const RetentionExecutionClaim: Model<IRetentionExecutionClaimDocument> =
  mongoose.models.RetentionExecutionClaim ||
  mongoose.model<IRetentionExecutionClaimDocument>(
    "RetentionExecutionClaim",
    RetentionExecutionClaimSchema
  );

export default RetentionExecutionClaim;

