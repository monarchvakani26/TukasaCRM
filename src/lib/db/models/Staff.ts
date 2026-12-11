import mongoose, { Schema, Model, Document } from "mongoose";
import { IWorkingHoursDay } from "@/types/models";

export interface IStaffDocument extends Document {
  userId?: mongoose.Types.ObjectId;
  name: string;
  phone: string;
  email?: string;
  role: string;
  specialties: mongoose.Types.ObjectId[];
  workingHours: IWorkingHoursDay[];
  isActive: boolean;
  colorCode: string;
  createdAt: Date;
  updatedAt: Date;
}

const WorkingHoursSchema = new Schema<IWorkingHoursDay>(
  {
    day: {
      type: Number,
      required: true,
      min: 0,
      max: 6,
    },
    isAvailable: {
      type: Boolean,
      default: true,
    },
    startTime: {
      type: String,
      default: "10:00",
      match: /^([01]\d|2[0-3]):([0-5]\d)$/,
    },
    endTime: {
      type: String,
      default: "19:00",
      match: /^([01]\d|2[0-3]):([0-5]\d)$/,
    },
  },
  { _id: false }
);

const StaffSchema = new Schema<IStaffDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      sparse: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, "Staff member name is required"],
      trim: true,
      maxlength: [100, "Name cannot exceed 100 characters"],
    },
    phone: {
      type: String,
      required: [true, "Phone number is required"],
      trim: true,
    },
    email: {
      type: String,
      lowercase: true,
      trim: true,
    },
    role: {
      type: String,
      default: "Senior Stylist",
      trim: true,
    },
    specialties: [
      {
        type: Schema.Types.ObjectId,
        ref: "Service",
      },
    ],
    workingHours: {
      type: [WorkingHoursSchema],
      default: () => [
        { day: 0, isAvailable: true, startTime: "10:00", endTime: "19:00" }, // Sun
        { day: 1, isAvailable: false, startTime: "10:00", endTime: "20:00" }, // Mon (Closed)
        { day: 2, isAvailable: true, startTime: "10:00", endTime: "20:00" }, // Tue
        { day: 3, isAvailable: true, startTime: "10:00", endTime: "20:00" }, // Wed
        { day: 4, isAvailable: true, startTime: "10:00", endTime: "20:00" }, // Thu
        { day: 5, isAvailable: true, startTime: "10:00", endTime: "20:00" }, // Fri
        { day: 6, isAvailable: true, startTime: "10:00", endTime: "20:30" }, // Sat
      ],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    colorCode: {
      type: String,
      default: "#846356",
    },
  },
  {
    timestamps: true,
  }
);

StaffSchema.index({ isActive: 1, name: 1 });

export const Staff: Model<IStaffDocument> =
  mongoose.models.Staff || mongoose.model<IStaffDocument>("Staff", StaffSchema);

export default Staff;

