import mongoose, { Schema, Model, Document } from "mongoose";

export interface ISystemRateLimitDocument extends Document {
  key: string;
  tokensUsed: number;
  maxTokens: number;
  windowSeconds: number;
  expiresAt: Date;
  lastDispatchedAt?: Date;
  nextSlotMs?: number;
  createdAt: Date;
  updatedAt: Date;
}

const SystemRateLimitSchema = new Schema<ISystemRateLimitDocument>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    tokensUsed: {
      type: Number,
      default: 0,
    },
    maxTokens: {
      type: Number,
      required: true,
    },
    windowSeconds: {
      type: Number,
      default: 1,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    lastDispatchedAt: {
      type: Date,
    },
    nextSlotMs: {
      type: Number,
    },
  },
  {
    timestamps: true,
  }
);

// TTL index to automatically clear expired rate limit windows after 2 minutes
SystemRateLimitSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SystemRateLimit: Model<ISystemRateLimitDocument> =
  mongoose.models.SystemRateLimit ||
  mongoose.model<ISystemRateLimitDocument>(
    "SystemRateLimit",
    SystemRateLimitSchema
  );

export default SystemRateLimit;

