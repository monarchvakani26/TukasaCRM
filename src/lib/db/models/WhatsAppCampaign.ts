import mongoose, { Schema, Model, Document } from "mongoose";
import { CampaignAudienceMode, CampaignStatus, ICampaignAuditEntry } from "@/types/models";

export interface IWhatsAppCampaignDocument extends Document {
  name: string;
  description?: string;
  offerTitle?: string;
  offerDescription?: string;
  messageContent?: string;
  campaignStartDate?: Date;
  campaignEndDate?: Date;
  audienceMode?: CampaignAudienceMode;
  adminApproved: boolean;
  approvedBy?: string;
  approvedAt?: Date;
  approvalNote?: string;
  rateLimitPerSecond: number;
  templateName: string;
  templateLanguage: string;
  templateParameters: Record<string, string>;
  audienceFilter: Record<string, any>;
  status: CampaignStatus;
  isImmutable: boolean;
  targetCount: number;
  eligibleCount: number;
  excludedCount: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  optOutCount: number;
  reconciliationRequiredCount: number;
  scheduledFor?: Date;
  startedAt?: Date;
  completedAt?: Date;
  pausedAt?: Date;
  activeDispatches?: number;
  errorThresholdHit: boolean;
  lastError?: string;
  creationIdempotencyKey?: string;
  auditLog: ICampaignAuditEntry[];
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const CampaignAuditSchema = new Schema<ICampaignAuditEntry>(
  {
    action: {
      type: String,
      enum: ["CREATED", "EDITED", "APPROVED", "ACTIVATED", "PAUSED", "RESUMED", "CANCELLED", "AUTO_HALTED", "COMPLETED"],
      required: true,
    },
    performedBy: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
    details: { type: String, maxlength: 500 },
  },
  { _id: false }
);

const WhatsAppCampaignSchema = new Schema<IWhatsAppCampaignDocument>(
  {
    name: {
      type: String,
      required: [true, "Campaign name is required"],
      trim: true,
      maxlength: [120, "Campaign name cannot exceed 120 characters"],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, "Description cannot exceed 500 characters"],
    },
    offerTitle: {
      type: String,
      trim: true,
      maxlength: [140, "Offer title cannot exceed 140 characters"],
    },
    offerDescription: {
      type: String,
      trim: true,
      maxlength: [500, "Offer description cannot exceed 500 characters"],
    },
    messageContent: {
      type: String,
      trim: true,
      maxlength: [2000, "Message content cannot exceed 2000 characters"],
    },
    campaignStartDate: { type: Date },
    campaignEndDate: { type: Date },
    audienceMode: {
      type: String,
      enum: ["ALL_ELIGIBLE", "ACTIVE_MEMBERS", "EXPIRING_MEMBERS", "CUSTOM"],
      default: "CUSTOM",
    },
    adminApproved: { type: Boolean, default: false, index: true },
    approvedBy: { type: String },
    approvedAt: { type: Date },
    approvalNote: { type: String, maxlength: 500 },
    rateLimitPerSecond: { type: Number, default: 10, min: 1, max: 10 },
    templateName: {
      type: String,
      required: [true, "Template name is required"],
      trim: true,
    },
    templateLanguage: {
      type: String,
      default: "en",
    },
    templateParameters: {
      type: Schema.Types.Mixed,
      default: {},
    },
    audienceFilter: {
      type: Schema.Types.Mixed,
      default: {},
    },
    status: {
      type: String,
      enum: ["DRAFT", "SCHEDULED", "PROCESSING", "PAUSED", "COMPLETED", "CANCELLED"],
      default: "DRAFT",
      index: true,
    },
    isImmutable: {
      type: Boolean,
      default: false,
    },
    targetCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    eligibleCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    excludedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    sentCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    deliveredCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    readCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    failedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    optOutCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    reconciliationRequiredCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    scheduledFor: {
      type: Date,
      index: true,
    },
    startedAt: {
      type: Date,
    },
    completedAt: {
      type: Date,
    },
    pausedAt: {
      type: Date,
    },
    activeDispatches: {
      type: Number,
      default: 0,
      min: 0,
    },
    errorThresholdHit: {
      type: Boolean,
      default: false,
    },
    lastError: {
      type: String,
    },
    creationIdempotencyKey: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    auditLog: {
      type: [CampaignAuditSchema],
      default: [],
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "CreatedBy user ID is required"],
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

WhatsAppCampaignSchema.index({ status: 1, scheduledFor: 1 });
WhatsAppCampaignSchema.index({ createdAt: -1 });

export const WhatsAppCampaign: Model<IWhatsAppCampaignDocument> =
  mongoose.models.WhatsAppCampaign ||
  mongoose.model<IWhatsAppCampaignDocument>(
    "WhatsAppCampaign",
    WhatsAppCampaignSchema
  );

export default WhatsAppCampaign;

