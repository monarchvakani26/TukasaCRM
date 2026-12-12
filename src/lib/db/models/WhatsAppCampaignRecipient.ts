import mongoose, { Schema, Model, Document } from "mongoose";
import { RecipientDeliveryStatus } from "@/types/models";

export interface IWhatsAppCampaignRecipientDocument extends Document {
  campaignId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  recipientPhone: string;
  recipientName: string;
  status: RecipientDeliveryStatus;
  metaMessageId?: string;
  messageLogId?: mongoose.Types.ObjectId;
  idempotencyKey: string;
  lockedAt?: Date;
  lockedBy?: string;
  attempts: number;
  maxAttempts: number;
  nextRetryAt?: Date;
  sentAt?: Date;
  deliveredAt?: Date;
  readAt?: Date;
  failedAt?: Date;
  error?: string;
  errorCode?: string;
  skipReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const WhatsAppCampaignRecipientSchema =
  new Schema<IWhatsAppCampaignRecipientDocument>(
    {
      campaignId: {
        type: Schema.Types.ObjectId,
        ref: "WhatsAppCampaign",
        required: [true, "Campaign ID is required"],
        index: true,
      },
      customerId: {
        type: Schema.Types.ObjectId,
        ref: "Customer",
        required: [true, "Customer ID is required"],
        index: true,
      },
      recipientPhone: {
        type: String,
        required: [true, "Recipient phone is required"],
        trim: true,
      },
      recipientName: {
        type: String,
        required: [true, "Recipient name is required"],
        trim: true,
      },
      status: {
        type: String,
        enum: [
          "PENDING",
          "PROCESSING",
          "SENT",
          "DELIVERED",
          "READ",
          "FAILED",
          "SKIPPED",
          "RECONCILIATION_REQUIRED",
        ],
        default: "PENDING",
        index: true,
      },
      metaMessageId: {
        type: String,
        sparse: true,
        index: true,
      },
      messageLogId: {
        type: Schema.Types.ObjectId,
        ref: "WhatsAppMessageLog",
      },
      idempotencyKey: {
        type: String,
        required: [true, "Idempotency key is required"],
        unique: true,
        index: true,
      },
      lockedAt: {
        type: Date,
      },
      lockedBy: {
        type: String,
        trim: true,
      },
      attempts: {
        type: Number,
        default: 0,
      },
      maxAttempts: {
        type: Number,
        default: 3,
        min: 1,
      },
      nextRetryAt: {
        type: Date,
        index: true,
      },
      sentAt: {
        type: Date,
      },
      deliveredAt: {
        type: Date,
      },
      readAt: {
        type: Date,
      },
      failedAt: {
        type: Date,
      },
      error: {
        type: String,
      },
      errorCode: {
        type: String,
      },
      skipReason: {
        type: String,
      },
    },
    {
      timestamps: true,
    }
  );

// UNIQUE CONSTRAINT: Guarantees a customer is never targeted more than once per campaign
WhatsAppCampaignRecipientSchema.index(
  { campaignId: 1, customerId: 1 },
  { unique: true }
);

// STATUS AGGREGATION INDEX: Rapid status counts and watchdog evaluation
WhatsAppCampaignRecipientSchema.index({
  campaignId: 1,
  status: 1,
});

// WORKER POLLING INDEX: Atomic batch lock queries
WhatsAppCampaignRecipientSchema.index({
  status: 1,
  lockedAt: 1,
  campaignId: 1,
});

export const WhatsAppCampaignRecipient: Model<IWhatsAppCampaignRecipientDocument> =
  mongoose.models.WhatsAppCampaignRecipient ||
  mongoose.model<IWhatsAppCampaignRecipientDocument>(
    "WhatsAppCampaignRecipient",
    WhatsAppCampaignRecipientSchema
  );

export default WhatsAppCampaignRecipient;

