import mongoose, { Schema, Model, Document } from "mongoose";
import { WhatsAppJobType, WhatsAppJobStatus } from "@/types/models";

export interface IWhatsAppScheduledJobDocument extends Document {
  jobType: WhatsAppJobType;
  appointmentId?: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  invoiceId?: mongoose.Types.ObjectId;
  recipientPhone: string;
  scheduledFor: Date;
  status: WhatsAppJobStatus;
  lockedAt?: Date;
  lockedBy?: string;
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  metadata?: Record<string, any>;
  idempotencyKey?: string;
  executedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const WhatsAppScheduledJobSchema = new Schema<IWhatsAppScheduledJobDocument>(
  {
    jobType: {
      type: String,
      enum: ["APPOINTMENT_REMINDER", "SERVICE_FOLLOWUP", "INVOICE_RECEIPT"],
      required: true,
      index: true,
    },
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: "Appointment",
      index: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
      index: true,
    },
    invoiceId: {
      type: Schema.Types.ObjectId,
      ref: "Invoice",
      index: true,
    },
    recipientPhone: {
      type: String,
      required: true,
      trim: true,
    },
    scheduledFor: {
      type: Date,
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["PENDING", "PROCESSING", "COMPLETED", "FAILED", "CANCELLED"],
      default: "PENDING",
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
    },
    lastError: {
      type: String,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
    idempotencyKey: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },
    executedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

// High performance index for cron worker polling
WhatsAppScheduledJobSchema.index({ status: 1, scheduledFor: 1 });
WhatsAppScheduledJobSchema.index({ appointmentId: 1, jobType: 1 });

export const WhatsAppScheduledJob: Model<IWhatsAppScheduledJobDocument> =
  mongoose.models.WhatsAppScheduledJob ||
  mongoose.model<IWhatsAppScheduledJobDocument>(
    "WhatsAppScheduledJob",
    WhatsAppScheduledJobSchema
  );

export default WhatsAppScheduledJob;

