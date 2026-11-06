import mongoose, { Schema, Model, Document } from "mongoose";
import {
  CustomerStatus,
  WhatsAppConsentStatus,
  WhatsAppConsentSource,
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
  totalVisits: number;
  totalSpend: number;
  lastVisitAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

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
  },
  {
    timestamps: true,
  }
);

// High-efficiency text search index for customer search (phone & name)
CustomerSchema.index({ name: "text", phone: "text" });
CustomerSchema.index({ lastVisitAt: -1 });
CustomerSchema.index({ totalSpend: -1 });

export const Customer: Model<ICustomerDocument> =
  mongoose.models.Customer ||
  mongoose.model<ICustomerDocument>("Customer", CustomerSchema);

export default Customer;
