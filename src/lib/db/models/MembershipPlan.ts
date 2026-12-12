import mongoose, { Schema, Model, Document } from "mongoose";

export type MembershipDiscountType = "NONE" | "PERCENTAGE" | "FLAT";
export type MembershipEligibilityMode = "ALL" | "INCLUDE" | "EXCLUDE";

export interface IMembershipFreeServiceBenefit {
  serviceId: mongoose.Types.ObjectId;
  serviceName: string;
  quantity: number;
  period: "TOTAL" | "MONTHLY";
}

export interface IMembershipMonthlyBenefit {
  code: string;
  title: string;
  description?: string;
  serviceId?: mongoose.Types.ObjectId;
  discountType: "FREE" | "PERCENTAGE" | "FLAT";
  discountValue: number;
  monthlyLimit: number;
}

export interface IMembershipPlanDocument extends Document {
  name: string;
  code: string;
  description?: string;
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
  isActive: boolean;
  createdBy: string;
  updatedBy?: string;
  auditLog: Array<{
    action: "CREATED" | "UPDATED" | "ACTIVATED" | "DEACTIVATED";
    by: string;
    timestamp: Date;
    details?: string;
  }>;
  createdAt: Date;
  updatedAt: Date;
}

const FreeServiceBenefitSchema = new Schema<IMembershipFreeServiceBenefit>(
  {
    serviceId: { type: Schema.Types.ObjectId, ref: "Service", required: true },
    serviceName: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: 1, default: 1 },
    period: { type: String, enum: ["TOTAL", "MONTHLY"], default: "TOTAL" },
  },
  { _id: false }
);

const MonthlyBenefitSchema = new Schema<IMembershipMonthlyBenefit>(
  {
    code: { type: String, required: true, trim: true, uppercase: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 300 },
    serviceId: { type: Schema.Types.ObjectId, ref: "Service" },
    discountType: { type: String, enum: ["FREE", "PERCENTAGE", "FLAT"], default: "FREE" },
    discountValue: { type: Number, min: 0, default: 0 },
    monthlyLimit: { type: Number, min: 1, default: 1 },
  },
  { _id: false }
);

const MembershipPlanSchema = new Schema<IMembershipPlanDocument>(
  {
    name: {
      type: String,
      required: [true, "Membership plan name is required"],
      trim: true,
      maxlength: 120,
      index: true,
    },
    code: {
      type: String,
      required: [true, "Plan code is required"],
      unique: true,
      trim: true,
      uppercase: true,
      maxlength: 40,
    },
    description: { type: String, trim: true, maxlength: 1000 },
    price: { type: Number, required: true, min: 0 },
    validityDays: { type: Number, required: true, min: 1, max: 3650 },
    discountType: {
      type: String,
      enum: ["NONE", "PERCENTAGE", "FLAT"],
      default: "PERCENTAGE",
    },
    discountValue: { type: Number, default: 0, min: 0 },
    maxDiscountPerVisit: { type: Number, min: 0 },
    freeServices: { type: [FreeServiceBenefitSchema], default: [] },
    monthlyBenefits: { type: [MonthlyBenefitSchema], default: [] },
    eligibilityMode: {
      type: String,
      enum: ["ALL", "INCLUDE", "EXCLUDE"],
      default: "ALL",
    },
    eligibleServiceIds: [{ type: Schema.Types.ObjectId, ref: "Service" }],
    excludedServiceIds: [{ type: Schema.Types.ObjectId, ref: "Service" }],
    isActive: { type: Boolean, default: true, index: true },
    createdBy: { type: String, required: true },
    updatedBy: { type: String },
    auditLog: {
      type: [
        {
          action: {
            type: String,
            enum: ["CREATED", "UPDATED", "ACTIVATED", "DEACTIVATED"],
            required: true,
          },
          by: { type: String, required: true },
          timestamp: { type: Date, default: Date.now },
          details: { type: String },
        },
      ],
      default: [],
    },
  },
  {
    timestamps: true,
    collection: "membership_plans",
  }
);

MembershipPlanSchema.pre("validate", function (next) {
  if (this.discountType === "PERCENTAGE" && this.discountValue > 100) {
    return next(new Error("Percentage discount cannot exceed 100%"));
  }
  next();
});

export const MembershipPlan: Model<IMembershipPlanDocument> =
  mongoose.models.MembershipPlan ||
  mongoose.model<IMembershipPlanDocument>("MembershipPlan", MembershipPlanSchema);

export default MembershipPlan;
