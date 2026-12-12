import mongoose, { Schema, Model, Document } from "mongoose";
import {
  IMembershipFreeServiceBenefit,
  IMembershipMonthlyBenefit,
  MembershipDiscountType,
  MembershipEligibilityMode,
} from "./MembershipPlan";

export type MembershipSubscriptionStatus = "ACTIVE" | "EXPIRED" | "SUSPENDED" | "CANCELLED";
export type MembershipPaymentStatus = "PAID" | "PENDING" | "PARTIAL" | "REFUNDED";

export interface IMembershipPlanSnapshot {
  name: string;
  code: string;
  price: number;
  validityDays: number;
  discountType: MembershipDiscountType;
  discountValue: number;
  maxDiscountPerVisit?: number;
  freeServices: IMembershipFreeServiceBenefit[];
  monthlyBenefits: IMembershipMonthlyBenefit[];
  eligibilityMode: MembershipEligibilityMode;
  eligibleServiceIds: mongoose.Types.ObjectId[];
  excludedServiceIds: mongoose.Types.ObjectId[];
}

export interface ICustomerMembershipDocument extends Document {
  membershipNumber: string;
  customerId: mongoose.Types.ObjectId;
  planId: mongoose.Types.ObjectId;
  planSnapshot: IMembershipPlanSnapshot;
  purchaseAmount: number;
  paymentStatus: MembershipPaymentStatus;
  paymentMethod?: "UPI" | "CASH" | "CARD" | "ONLINE";
  startDate: Date;
  expiryDate: Date;
  status: MembershipSubscriptionStatus;
  freeServiceUsage: Array<{
    serviceId: mongoose.Types.ObjectId;
    totalUsed: number;
    monthlyUsed: Record<string, number>; // key: "YYYY-MM"
  }>;
  monthlyBenefitUsage: Array<{
    benefitCode: string;
    monthlyUsed: Record<string, number>;
  }>;
  totalSavings: number;
  redemptionCount: number;
  renewalHistory: Array<{
    renewedAt: Date;
    previousExpiryDate: Date;
    newExpiryDate: Date;
    amountPaid: number;
    paymentMethod?: string;
    performedBy: string;
    notes?: string;
  }>;
  statusHistory: Array<{
    action: "CREATED" | "RENEWED" | "SUSPENDED" | "REACTIVATED" | "CANCELLED" | "EXPIRED";
    previousStatus?: MembershipSubscriptionStatus;
    newStatus: MembershipSubscriptionStatus;
    performedBy: string;
    performedByName?: string;
    notes?: string;
    timestamp: Date;
  }>;
  notes?: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const CustomerMembershipSchema = new Schema<ICustomerMembershipDocument>(
  {
    membershipNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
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
      index: true,
    },
    planSnapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
    purchaseAmount: { type: Number, required: true, min: 0 },
    paymentStatus: {
      type: String,
      enum: ["PAID", "PENDING", "PARTIAL", "REFUNDED"],
      default: "PAID",
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: ["UPI", "CASH", "CARD", "ONLINE"],
    },
    startDate: { type: Date, required: true, index: true },
    expiryDate: { type: Date, required: true, index: true },
    status: {
      type: String,
      enum: ["ACTIVE", "EXPIRED", "SUSPENDED", "CANCELLED"],
      default: "ACTIVE",
      index: true,
    },
    freeServiceUsage: {
      type: [
        {
          serviceId: { type: Schema.Types.ObjectId, ref: "Service", required: true },
          totalUsed: { type: Number, default: 0, min: 0 },
          monthlyUsed: { type: Schema.Types.Mixed, default: {} },
        },
      ],
      default: [],
    },
    monthlyBenefitUsage: {
      type: [
        {
          benefitCode: { type: String, required: true, trim: true, uppercase: true },
          monthlyUsed: { type: Schema.Types.Mixed, default: {} },
        },
      ],
      default: [],
    },
    totalSavings: { type: Number, default: 0, min: 0 },
    redemptionCount: { type: Number, default: 0, min: 0 },
    renewalHistory: {
      type: [
        {
          renewedAt: { type: Date, default: Date.now },
          previousExpiryDate: { type: Date, required: true },
          newExpiryDate: { type: Date, required: true },
          amountPaid: { type: Number, required: true, min: 0 },
          paymentMethod: { type: String },
          performedBy: { type: String, required: true },
          notes: { type: String },
        },
      ],
      default: [],
    },
    statusHistory: {
      type: [
        {
          action: {
            type: String,
            enum: ["CREATED", "RENEWED", "SUSPENDED", "REACTIVATED", "CANCELLED", "EXPIRED"],
            required: true,
          },
          previousStatus: {
            type: String,
            enum: ["ACTIVE", "EXPIRED", "SUSPENDED", "CANCELLED"],
          },
          newStatus: {
            type: String,
            enum: ["ACTIVE", "EXPIRED", "SUSPENDED", "CANCELLED"],
            required: true,
          },
          performedBy: { type: String, required: true },
          performedByName: { type: String },
          notes: { type: String },
          timestamp: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
    notes: { type: String, trim: true, maxlength: 500 },
    createdBy: { type: String, required: true },
  },
  {
    timestamps: true,
    collection: "customer_memberships",
  }
);

CustomerMembershipSchema.index({ customerId: 1, status: 1 });
CustomerMembershipSchema.index({ status: 1, expiryDate: 1 });

export const CustomerMembership: Model<ICustomerMembershipDocument> =
  mongoose.models.CustomerMembership ||
  mongoose.model<ICustomerMembershipDocument>("CustomerMembership", CustomerMembershipSchema);

export default CustomerMembership;
