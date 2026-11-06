import mongoose, { Schema, Model, Document } from "mongoose";
import {
  WhatsAppMessageStatus,
  WhatsAppMessageType,
  WhatsAppDirection,
  IWhatsAppMessageLog,
} from "@/types/models";

export interface IWhatsAppMessageLogDocument
  extends Omit<IWhatsAppMessageLog, "_id">,
    Document {}

const WhatsAppMessageLogSchema = new Schema<IWhatsAppMessageLogDocument>(
  {
    recipientPhone: {
      type: String,
      required: [true, "Recipient phone is required"],
      trim: true,
      index: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      index: true,
    },
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: "Appointment",
      index: true,
    },
    invoiceId: {
      type: Schema.Types.ObjectId,
      ref: "Invoice",
      index: true,
    },
    direction: {
      type: String,
      enum: ["OUTBOUND", "INBOUND"],
      default: "OUTBOUND",
      index: true,
    },
    messageType: {
      type: String,
      enum: ["TEMPLATE", "TEXT"],
      default: "TEMPLATE",
    },
    templateName: {
      type: String,
      trim: true,
      index: true,
    },
    templateLanguage: {
      type: String,
      default: "en",
    },
    parameters: {
      type: Schema.Types.Mixed,
    },
    bodyText: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      enum: ["QUEUED", "SENT", "DELIVERED", "READ", "FAILED"],
      default: "QUEUED",
      index: true,
    },
    metaMessageId: {
      type: String,
      trim: true,
      sparse: true,
      index: true,
    },
    error: {
      code: { type: String },
      message: { type: String },
      details: { type: Schema.Types.Mixed },
    },
    retryCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    idempotencyKey: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    sentAt: { type: Date },
    deliveredAt: { type: Date },
    readAt: { type: Date },
    failedAt: { type: Date },
  },
  {
    timestamps: true,
  }
);

WhatsAppMessageLogSchema.index({ createdAt: -1 });
WhatsAppMessageLogSchema.index({ recipientPhone: 1, createdAt: -1 });
WhatsAppMessageLogSchema.index({ status: 1, createdAt: -1 });

export const WhatsAppMessageLog: Model<IWhatsAppMessageLogDocument> =
  mongoose.models.WhatsAppMessageLog ||
  mongoose.model<IWhatsAppMessageLogDocument>(
    "WhatsAppMessageLog",
    WhatsAppMessageLogSchema
  );

export default WhatsAppMessageLog;

