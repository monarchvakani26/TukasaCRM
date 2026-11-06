import mongoose, { Schema, Model, Document } from "mongoose";
import { IAudienceFilter } from "@/types/models";

export interface ISavedAudienceSegmentDocument extends Document {
  name: string;
  description?: string;
  criteria: IAudienceFilter & { consentStatus: "CONSENTED" };
  cachedTotalCount: number;
  cachedEligibleCount: number;
  lastCalculatedAt: Date;
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const SavedAudienceSegmentSchema = new Schema<ISavedAudienceSegmentDocument>(
  {
    name: {
      type: String,
      required: [true, "Segment name is required"],
      trim: true,
      unique: true,
      maxlength: [100, "Segment name cannot exceed 100 characters"],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [300, "Description cannot exceed 300 characters"],
    },
    criteria: {
      type: Schema.Types.Mixed,
      required: [true, "Segmentation criteria is required"],
    },
    cachedTotalCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    cachedEligibleCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastCalculatedAt: {
      type: Date,
      default: Date.now,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "CreatedBy user ID is required"],
    },
  },
  {
    timestamps: true,
  }
);

export const SavedAudienceSegment: Model<ISavedAudienceSegmentDocument> =
  mongoose.models.SavedAudienceSegment ||
  mongoose.model<ISavedAudienceSegmentDocument>(
    "SavedAudienceSegment",
    SavedAudienceSegmentSchema
  );

export default SavedAudienceSegment;

