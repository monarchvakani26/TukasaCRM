import mongoose, { Schema, Model, Document } from "mongoose";
import { ServiceCategory } from "@/types/models";

export interface IServiceDocument extends Document {
  name: string;
  category: ServiceCategory;
  durationMinutes: number;
  bufferTimeMinutes: number;
  price: number;
  description?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ServiceSchema = new Schema<IServiceDocument>(
  {
    name: {
      type: String,
      required: [true, "Service name is required"],
      trim: true,
      maxlength: [120, "Name cannot exceed 120 characters"],
      index: true,
    },
    category: {
      type: String,
      required: [true, "Category is required"],
      enum: [
        "HAIRCUT",
        "HAIR_COLOR",
        "HAIR_SPA",
        "FACIAL_SKINCARE",
        "NAILS",
        "MAKEUP_BRIDAL",
        "MASSAGE_BODY",
        "WAXING_THREADING",
        "OTHER",
      ],
      default: "HAIRCUT",
      index: true,
    },
    durationMinutes: {
      type: Number,
      required: [true, "Duration is required"],
      min: [5, "Duration must be at least 5 minutes"],
      max: [480, "Duration cannot exceed 8 hours"],
    },
    bufferTimeMinutes: {
      type: Number,
      default: 0,
      min: [0, "Buffer time cannot be negative"],
    },
    price: {
      type: Number,
      required: [true, "Price is required"],
      min: [0, "Price cannot be negative"],
    },
    description: {
      type: String,
      maxlength: [1000, "Description cannot exceed 1000 characters"],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

ServiceSchema.index({ isActive: 1, category: 1 });

export const Service: Model<IServiceDocument> =
  mongoose.models.Service ||
  mongoose.model<IServiceDocument>("Service", ServiceSchema);

export default Service;

