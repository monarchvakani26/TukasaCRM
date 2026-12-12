import mongoose, { Schema, Model, Document } from "mongoose";

export type MembershipOtpStatus =
  | "PENDING"
  | "VERIFIED"
  | "EXPIRED"
  | "LOCKED"
  | "CONSUMED"
  | "INVALIDATED";

export type MembershipOtpAuditEvent =
  | "REQUESTED"
  | "INVALIDATED_PRIOR"
  | "ATTEMPT_FAILED"
  | "VERIFIED"
  | "LOCKED"
  | "EXPIRED"
  | "CONSUMED"
  | "REPLAY_BLOCKED";

export interface IMembershipOtpDocument extends Document {
  customerId: mongoose.Types.ObjectId;
  membershipId: mongoose.Types.ObjectId;
  billingTransactionId: string;
  invoiceId?: mongoose.Types.ObjectId;
  otpHash: string;
  purpose: "MEMBERSHIP_REDEMPTION";
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
  cooldownUntil: Date;
  status: MembershipOtpStatus;
  verifiedAt?: Date;
  consumedAt?: Date;
  deliveryMode: "SIMULATION" | "LIVE";
  messageLogId?: mongoose.Types.ObjectId;
  requestedBy: string;
  requestedByName?: string;
  auditLog: Array<{
    event: MembershipOtpAuditEvent;
    actorId: string;
    timestamp: Date;
    details?: string;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const MembershipOtpSchema = new Schema<IMembershipOtpDocument>(
  {
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
      index: true,
    },
    membershipId: {
      type: Schema.Types.ObjectId,
      ref: "CustomerMembership",
      required: true,
      index: true,
    },
    billingTransactionId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      index: true,
    },
    invoiceId: {
      type: Schema.Types.ObjectId,
      ref: "Invoice",
    },
    otpHash: {
      type: String,
      required: true,
      select: false,
    },
    purpose: {
      type: String,
      enum: ["MEMBERSHIP_REDEMPTION"],
      default: "MEMBERSHIP_REDEMPTION",
    },
    attempts: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 5, min: 1 },
    expiresAt: { type: Date, required: true, index: true },
    cooldownUntil: { type: Date, required: true },
    status: {
      type: String,
      enum: ["PENDING", "VERIFIED", "EXPIRED", "LOCKED", "CONSUMED", "INVALIDATED"],
      default: "PENDING",
      index: true,
    },
    verifiedAt: { type: Date },
    consumedAt: { type: Date },
    deliveryMode: {
      type: String,
      enum: ["SIMULATION", "LIVE"],
      default: "SIMULATION",
    },
    messageLogId: {
      type: Schema.Types.ObjectId,
      ref: "WhatsAppMessageLog",
    },
    requestedBy: { type: String, required: true },
    requestedByName: { type: String },
    auditLog: {
      type: [
        {
          event: {
            type: String,
            enum: [
              "REQUESTED",
              "INVALIDATED_PRIOR",
              "ATTEMPT_FAILED",
              "VERIFIED",
              "LOCKED",
              "EXPIRED",
              "CONSUMED",
              "REPLAY_BLOCKED",
            ],
            required: true,
          },
          actorId: { type: String, required: true },
          timestamp: { type: Date, default: Date.now },
          details: { type: String },
        },
      ],
      default: [],
    },
  },
  {
    timestamps: true,
    collection: "membership_otps",
  }
);

MembershipOtpSchema.index({ membershipId: 1, billingTransactionId: 1, status: 1 });
MembershipOtpSchema.index({ customerId: 1, createdAt: -1 });

export const MembershipOtp: Model<IMembershipOtpDocument> =
  mongoose.models.MembershipOtp ||
  mongoose.model<IMembershipOtpDocument>("MembershipOtp", MembershipOtpSchema);

export default MembershipOtp;
