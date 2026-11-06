import mongoose, { Schema, Model, Document } from "mongoose";

export interface ICustomerDocument extends Document {
  name: string;
  phone: string;
  email?: string;
  gender?: "FEMALE" | "MALE" | "OTHER" | "PREFER_NOT_TO_SAY";
  notes?: string;
  tags: string[];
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
    notes: {
      type: String,
      maxlength: [2000, "Notes cannot exceed 2000 characters"],
    },
    tags: {
      type: [String],
      default: [],
      index: true,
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

