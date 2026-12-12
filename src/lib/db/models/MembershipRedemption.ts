import mongoose, { Schema, Model, Document } from "mongoose";

export type RedemptionBenefitType =
  | "PERCENTAGE_DISCOUNT"
  | "FLAT_DISCOUNT"
  | "FREE_SERVICE"
  | "MONTHLY_BENEFIT"
  | "COMBINED";

export interface IMembershipRedemptionDocument extends Document {
  membershipId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  planId: mongoose.Types.ObjectId;
  invoiceId?: mongoose.Types.ObjectId;
  billingTransactionId: string;
  otpId: mongoose.Types.ObjectId;
  benefitType: RedemptionBenefitType;
  eligibleSubtotal: number;
  discountAmount: number;
  serviceIds: mongoose.Types.ObjectId[];
  freeServicesApplied: Array<{
    serviceId: mongoose.Types.ObjectId;
    serviceName: string;
    quantity: number;
    valueSaved: number;
  }>;
  monthlyBenefitApplied?: {
    benefitCode: string;
    title: string;
    valueSaved: number;
  };
  redeemedBy: string;
  redeemedByName?: string;
  redeemedAt: Date;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const MembershipRedemptionSchema = new Schema<IMembershipRedemptionDocument>(
  {
    membershipId: {
      type: Schema.Types.ObjectId,
      ref: "CustomerMembership",
      required: true,
      index: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
      index: true,
    },
    planId: {
      type: Schema.Types.ObjectId,
      ref: "MembershipPlan",
      required: true,
    },
    invoiceId: {
      type: Schema.Types.ObjectId,
      ref: "Invoice",
    },
    billingTransactionId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    otpId: {
      type: Schema.Types.ObjectId,
      ref: "MembershipOtp",
      required: true,
      unique: true,
    },
    benefitType: {
      type: String,
      enum: ["PERCENTAGE_DISCOUNT", "FLAT_DISCOUNT", "FREE_SERVICE", "MONTHLY_BENEFIT", "COMBINED"],
      required: true,
    },
    eligibleSubtotal: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, required: true, min: 0 },
    serviceIds: [{ type: Schema.Types.ObjectId, ref: "Service" }],
    freeServicesApplied: {
      type: [
        {
          serviceId: { type: Schema.Types.ObjectId, ref: "Service", required: true },
          serviceName: { type: String, required: true },
          quantity: { type: Number, required: true, min: 1 },
          valueSaved: { type: Number, required: true, min: 0 },
        },
      ],
      default: [],
    },
    monthlyBenefitApplied: {
      benefitCode: { type: String },
      title: { type: String },
      valueSaved: { type: Number, min: 0 },
    },
    redeemedBy: { type: String, required: true },
    redeemedByName: { type: String },
    redeemedAt: { type: Date, default: Date.now, index: true },
    notes: { type: String, trim: true, maxlength: 500 },
  },
  {
    timestamps: true,
    collection: "membership_redemptions",
  }
);

// Prevent duplicate redemption on the same billing transaction or invoice
MembershipRedemptionSchema.index(
  { membershipId: 1, billingTransactionId: 1 },
  { unique: true }
);
MembershipRedemptionSchema.index(
  { invoiceId: 1 },
  { unique: true, sparse: true }
);

export const MembershipRedemption: Model<IMembershipRedemptionDocument> =
  mongoose.models.MembershipRedemption ||
  mongoose.model<IMembershipRedemptionDocument>(
    "MembershipRedemption",
    MembershipRedemptionSchema
  );

export default MembershipRedemption;
