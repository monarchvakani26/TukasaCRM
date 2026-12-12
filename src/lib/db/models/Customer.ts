import mongoose, { Schema, Model, Document } from "mongoose";
import {
  CustomerStatus,
  WhatsAppConsentStatus,
  MarketingChannelConsentStatus,
  WhatsAppConsentSource,
  ConsentEvidenceType,
  IConsentEvidence,
  IConsentAuditEntry,
} from "@/types/models";

export interface ICustomerDocument extends Document {
  name: string;
  phone: string;
  email?: string;
  gender?: "FEMALE" | "MALE" | "OTHER" | "PREFER_NOT_TO_SAY";
  address?: string;
  notes?: string;
  tags: string[];
  status: CustomerStatus;
  whatsappConsent: WhatsAppConsentStatus;
  whatsappConsentUpdatedAt?: Date;
  whatsappConsentSource?: WhatsAppConsentSource;
  emailConsent: MarketingChannelConsentStatus;
  emailConsentUpdatedAt?: Date;
  emailConsentSource?: WhatsAppConsentSource;
  consentEvidence?: IConsentEvidence;
  consentAuditLog?: IConsentAuditEntry[];
  totalVisits: number;
  totalSpend: number;
  lastVisitAt?: Date;
  birthday?: {
    day: number;
    month: number;
    year?: number;
  };
  birthdayDate?: Date;
  lastServiceAtByCategory?: Map<string, Date>;
  serviceCategories: string[];
  lastServiceCategory?: string;
  marketingCooldownUntil?: Date;
  lastMarketingMessageAt?: Date;
  lastBirthdayCampaignYear?: number;
  retentionHistory?: Map<string, Date>;
  createdAt: Date;
  updatedAt: Date;
}

const ConsentEvidenceSchema = new Schema<IConsentEvidence>(
  {
    evidenceType: {
      type: String,
      enum: ["WRITTEN_FORM", "DIGITAL_CHECKBOX", "INBOUND_KEYWORD", "VERIFIED_VERBAL"],
      required: [true, "Evidence type is required"],
    },
    referenceId: {
      type: String,
      trim: true,
      maxlength: 100,
      required: [true, "Reference ID or document identifier is required"],
    },
    notes: { type: String, trim: true, maxlength: 500 },
    recordedBy: { type: String, required: [true, "RecordedBy user ID is required"] },
    verifiedVerbalDetails: {
      verifiedBy: { type: String },
      verifiedAt: { type: Date },
      context: { type: String, maxlength: 300 },
    },
    recordedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const ConsentAuditEntrySchema = new Schema<IConsentAuditEntry>(
  {
    previousStatus: {
      type: String,
      enum: ["CONSENTED", "OPTED_OUT", "PENDING"],
      required: true,
    },
    newStatus: {
      type: String,
      enum: ["CONSENTED", "OPTED_OUT", "PENDING"],
      required: true,
    },
    source: {
      type: String,
      enum: ["CRM_MANUAL", "WEB_BOOKING", "WHATSAPP_INBOUND", "IMPORT"],
      required: true,
    },
    evidenceType: {
      type: String,
      enum: ["WRITTEN_FORM", "DIGITAL_CHECKBOX", "INBOUND_KEYWORD", "VERIFIED_VERBAL"],
    },
    referenceId: { type: String, trim: true, maxlength: 100 },
    notes: { type: String, trim: true, maxlength: 500 },
    verifiedVerbalDetails: {
      verifiedBy: { type: String },
      verifiedAt: { type: Date },
      context: { type: String, maxlength: 300 },
    },
    performedBy: { type: String, required: true },
    performedByName: { type: String },
    timestamp: { type: Date, default: Date.now },
  },
  { _id: false }
);

const CustomerSchema = new Schema<ICustomerDocument>(
  {
    name: {
      type: String,
      required: [true, "Customer name is required"],
      trim: true,
      maxlength: [100, "Name cannot exceed 100 characters"],
    },
    phone: {
      type: String,
      required: [true, "Phone number is required"],
      unique: true,
      trim: true,
      index: true,
      match: [/^\d{10}$/, "Phone must be a valid 10-digit mobile number"],
    },
    email: {
      type: String,
      lowercase: true,
      trim: true,
      sparse: true,
    },
    gender: {
      type: String,
      enum: ["FEMALE", "MALE", "OTHER", "PREFER_NOT_TO_SAY"],
      default: "PREFER_NOT_TO_SAY",
    },
    address: {
      type: String,
      maxlength: [300, "Address cannot exceed 300 characters"],
      trim: true,
    },
    notes: {
      type: String,
      maxlength: [2000, "Notes cannot exceed 2000 characters"],
    },
    tags: {
      type: [String],
      default: [],
      index: true,
    },
    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE", "VIP", "BLOCKED"],
      default: "ACTIVE",
      index: true,
    },
    whatsappConsent: {
      type: String,
      enum: ["CONSENTED", "OPTED_OUT", "PENDING"],
      default: "PENDING",
      index: true,
    },
    whatsappConsentUpdatedAt: {
      type: Date,
      default: Date.now,
    },
    whatsappConsentSource: {
      type: String,
      enum: ["CRM_MANUAL", "WEB_BOOKING", "WHATSAPP_INBOUND", "IMPORT"],
      default: "CRM_MANUAL",
    },
    emailConsent: {
      type: String,
      enum: ["UNKNOWN", "CONSENTED", "OPTED_OUT"],
      default: "UNKNOWN",
      index: true,
    },
    emailConsentUpdatedAt: {
      type: Date,
      default: Date.now,
    },
    emailConsentSource: {
      type: String,
      enum: ["CRM_MANUAL", "WEB_BOOKING", "WHATSAPP_INBOUND", "IMPORT"],
      default: "CRM_MANUAL",
    },
    consentEvidence: {
      type: ConsentEvidenceSchema,
    },
    consentAuditLog: {
      type: [ConsentAuditEntrySchema],
      default: [],
    },
    totalVisits: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalSpend: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastVisitAt: {
      type: Date,
    },
    birthday: {
      day: { type: Number, min: 1, max: 31 },
      month: { type: Number, min: 1, max: 12 },
      year: { type: Number },
    },
    birthdayDate: {
      type: Date,
    },
    lastServiceAtByCategory: {
      type: Map,
      of: Date,
      default: () => new Map(),
    },
    serviceCategories: {
      type: [String],
      default: [],
      index: true,
    },
    lastServiceCategory: {
      type: String,
      trim: true,
    },
    marketingCooldownUntil: {
      type: Date,
      index: true,
    },
    lastMarketingMessageAt: {
      type: Date,
    },
    lastBirthdayCampaignYear: {
      type: Number,
      index: true,
    },
    retentionHistory: {
      type: Map,
      of: Date,
      default: () => new Map(),
    },
  },
  {
    timestamps: true,
  }
);

CustomerSchema.pre("validate", function (next) {
  if (this.whatsappConsent === "CONSENTED") {
    if (!this.consentEvidence || !this.consentEvidence.referenceId) {
      return next(
        new Error(
          "Customer cannot be marked CONSENTED without documented consent evidence and a valid referenceId"
        )
      );
    }
    if (
      this.consentEvidence.evidenceType === "VERIFIED_VERBAL" &&
      (!this.consentEvidence.verifiedVerbalDetails?.verifiedBy ||
        !this.consentEvidence.verifiedVerbalDetails?.context)
    ) {
      return next(
        new Error(
          "VERIFIED_VERBAL consent requires verifiedBy attribution and context"
        )
      );
    }
  }
  next();
});

// High-efficiency text search index for customer search (phone & name)
CustomerSchema.index({ name: "text", phone: "text" });
CustomerSchema.index({ lastVisitAt: -1 });
CustomerSchema.index({ totalSpend: -1 });
CustomerSchema.index({ "birthday.month": 1, "birthday.day": 1 });
CustomerSchema.index({ whatsappConsent: 1, lastVisitAt: -1 });
CustomerSchema.index({ whatsappConsent: 1, marketingCooldownUntil: 1 });
CustomerSchema.index({ whatsappConsent: 1, totalSpend: -1 });

export const Customer: Model<ICustomerDocument> =
  mongoose.models.Customer ||
  mongoose.model<ICustomerDocument>("Customer", CustomerSchema);

export default Customer;
