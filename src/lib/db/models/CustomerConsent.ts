import mongoose, { Schema, Model, Document } from "mongoose";
import {
  MarketingChannelConsentStatus,
  WhatsAppConsentSource,
  WhatsAppConsentStatus,
} from "@/types/models";

export interface IChannelConsentState {
  status: MarketingChannelConsentStatus;
  source: WhatsAppConsentSource;
  evidenceType?: string;
  referenceId?: string;
  notes?: string;
  updatedAt: Date;
  updatedBy?: string;
}

export interface ICustomerConsentDocument extends Document {
  customerId: mongoose.Types.ObjectId;
  phone: string;
  email?: string;
  whatsapp: IChannelConsentState;
  emailChannel: IChannelConsentState;
  createdAt: Date;
  updatedAt: Date;
}

const ChannelConsentStateSchema = new Schema<IChannelConsentState>(
  {
    status: {
      type: String,
      enum: ["UNKNOWN", "CONSENTED", "OPTED_OUT"],
      default: "UNKNOWN",
      required: true,
    },
    source: {
      type: String,
      enum: ["CRM_MANUAL", "WEB_BOOKING", "WHATSAPP_INBOUND", "IMPORT"],
      default: "CRM_MANUAL",
    },
    evidenceType: { type: String, trim: true, maxlength: 60 },
    referenceId: { type: String, trim: true, maxlength: 120 },
    notes: { type: String, trim: true, maxlength: 500 },
    updatedAt: { type: Date, default: Date.now },
    updatedBy: { type: String, trim: true, maxlength: 100 },
  },
  { _id: false }
);

const CustomerConsentSchema = new Schema<ICustomerConsentDocument>(
  {
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
      unique: true,
      index: true,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      sparse: true,
    },
    whatsapp: {
      type: ChannelConsentStateSchema,
      default: () => ({ status: "UNKNOWN", source: "CRM_MANUAL", updatedAt: new Date() }),
    },
    emailChannel: {
      type: ChannelConsentStateSchema,
      default: () => ({ status: "UNKNOWN", source: "CRM_MANUAL", updatedAt: new Date() }),
    },
  },
  {
    timestamps: true,
    collection: "customer_consents",
  }
);

CustomerConsentSchema.index({ "whatsapp.status": 1, "emailChannel.status": 1 });

export const CustomerConsent: Model<ICustomerConsentDocument> =
  mongoose.models.CustomerConsent ||
  mongoose.model<ICustomerConsentDocument>("CustomerConsent", CustomerConsentSchema);

export function mapCustomerWhatsappToChannelStatus(
  status?: WhatsAppConsentStatus | string
): MarketingChannelConsentStatus {
  if (status === "CONSENTED") return "CONSENTED";
  if (status === "OPTED_OUT") return "OPTED_OUT";
  return "UNKNOWN";
}

export async function upsertCustomerConsentRecord(input: {
  customerId: mongoose.Types.ObjectId | string;
  phone: string;
  email?: string;
  whatsappStatus?: WhatsAppConsentStatus | MarketingChannelConsentStatus;
  whatsappSource?: WhatsAppConsentSource;
  emailStatus?: MarketingChannelConsentStatus;
  emailSource?: WhatsAppConsentSource;
  evidenceType?: string;
  referenceId?: string;
  notes?: string;
  updatedBy?: string;
}): Promise<void> {
  const waStatus = mapCustomerWhatsappToChannelStatus(input.whatsappStatus);
  const emStatus: MarketingChannelConsentStatus =
    input.emailStatus === "CONSENTED" || input.emailStatus === "OPTED_OUT"
      ? input.emailStatus
      : "UNKNOWN";
  const now = new Date();

  const updateSet: Record<string, any> = {
    phone: input.phone,
  };
  if (input.email) updateSet.email = input.email.toLowerCase().trim();

  if (input.whatsappStatus !== undefined) {
    updateSet.whatsapp = {
      status: waStatus,
      source: input.whatsappSource || "CRM_MANUAL",
      evidenceType: input.evidenceType,
      referenceId: input.referenceId,
      notes: input.notes,
      updatedAt: now,
      updatedBy: input.updatedBy,
    };
  }

  if (input.emailStatus !== undefined) {
    updateSet.emailChannel = {
      status: emStatus,
      source: input.emailSource || "CRM_MANUAL",
      evidenceType: input.evidenceType,
      referenceId: input.referenceId,
      notes: input.notes,
      updatedAt: now,
      updatedBy: input.updatedBy,
    };
  }

  await CustomerConsent.updateOne(
    { customerId: input.customerId },
    {
      $set: updateSet,
      $setOnInsert: {
        customerId: input.customerId,
        ...(input.whatsappStatus === undefined
          ? { whatsapp: { status: "UNKNOWN", source: "IMPORT", updatedAt: now } }
          : {}),
        ...(input.emailStatus === undefined
          ? { emailChannel: { status: "UNKNOWN", source: "IMPORT", updatedAt: now } }
          : {}),
      },
    },
    { upsert: true }
  );
}

export default CustomerConsent;
