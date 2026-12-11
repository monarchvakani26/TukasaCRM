import mongoose, { Schema, Model, Document } from "mongoose";
import {
  ServiceCategory,
  ServiceItemKind,
  WebsiteCategoryId,
} from "@/types/models";

export type { WebsiteCategoryId, ServiceItemKind };

export interface IServiceDocument extends Document {
  slug?: string;
  name: string;
  category: ServiceCategory;
  websiteCategoryId?: WebsiteCategoryId;
  group?: string;
  label?: string;
  durationMinutes: number;
  bufferTimeMinutes: number;
  price: number;
  priceFrom?: boolean;
  signature?: boolean;
  itemKind?: ServiceItemKind;
  addOnCategoryIds?: WebsiteCategoryId[];
  description?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ServiceSchema = new Schema<IServiceDocument>(
  {
    slug: {
      type: String,
      trim: true,
      lowercase: true,
      unique: true,
      sparse: true,
    },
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
    websiteCategoryId: {
      type: String,
      enum: ["hair", "beauty", "makeup", "nails"],
    },
    group: {
      type: String,
      trim: true,
      maxlength: [120, "Group cannot exceed 120 characters"],
    },
    label: {
      type: String,
      trim: true,
      maxlength: [120, "Label cannot exceed 120 characters"],
    },
    durationMinutes: {
      type: Number,
      required: [true, "Duration is required"],
      min: [5, "Duration must be at least 5 minutes"],
      max: [600, "Duration cannot exceed 10 hours"],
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
    priceFrom: {
      type: Boolean,
      default: false,
    },
    signature: {
      type: Boolean,
      default: false,
    },
    itemKind: {
      type: String,
      enum: ["SERVICE", "ADDON"],
      default: "SERVICE",
      index: true,
    },
    addOnCategoryIds: {
      type: [String],
      default: [],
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

