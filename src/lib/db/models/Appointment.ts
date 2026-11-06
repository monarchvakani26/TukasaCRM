import mongoose, { Schema, Model, Document } from "mongoose";
import { AppointmentStatus, AppointmentSource } from "@/types/models";

export interface IAppointmentDocument extends Document {
  bookingReference: string;
  customerId: mongoose.Types.ObjectId;
  serviceId: mongoose.Types.ObjectId;
  staffId?: mongoose.Types.ObjectId;
  date: string; // "YYYY-MM-DD"
  startTime: string; // "10:00"
  endTime: string; // "10:45"
  startAt: Date;
  endAt: Date;
  slotLocks: string[]; // Discrete 15-minute interval lock tokens for atomic anti-double booking
  status: AppointmentStatus;
  source: AppointmentSource;
  price: number;
  notes?: string;
  confirmationSentAt?: Date;
  reminderSentAt?: Date;
  followupSentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Generate discrete 15-minute slot lock tokens for a given time interval
 * Example: 10:00 to 10:45 on 2026-11-10 for staff 123
 * Yields: ["2026-11-10_123_10:00", "2026-11-10_123_10:15", "2026-11-10_123_10:30"]
 */
export function generateSlotLockTokens(
  date: string,
  staffId: string,
  startTime: string,
  endTime: string
): string[] {
  const [startH, startM] = startTime.split(":").map(Number);
  const [endH, endM] = endTime.split(":").map(Number);

  let currentMinutes = startH * 60 + startM;
  const endMinutes = endH * 60 + endM;

  const tokens: string[] = [];
  const intervalMinutes = 15;

  while (currentMinutes < endMinutes) {
    const h = Math.floor(currentMinutes / 60);
    const m = currentMinutes % 60;
    const timeToken = `${h.toString().padStart(2, "0")}:${m
      .toString()
      .padStart(2, "0")}`;
    tokens.push(`${date}_${staffId}_${timeToken}`);
    currentMinutes += intervalMinutes;
  }

  return tokens;
}

const AppointmentSchema = new Schema<IAppointmentDocument>(
  {
    bookingReference: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: [true, "Customer is required"],
      index: true,
    },
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: "Service",
      required: [true, "Service is required"],
      index: true,
    },
    staffId: {
      type: Schema.Types.ObjectId,
      ref: "Staff",
      index: true,
    },
    date: {
      type: String,
      required: [true, "Date (YYYY-MM-DD) is required"],
      match: [/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD format"],
      index: true,
    },
    startTime: {
      type: String,
      required: [true, "Start time is required"],
      match: /^([01]\d|2[0-3]):([0-5]\d)$/,
    },
    endTime: {
      type: String,
      required: [true, "End time is required"],
      match: /^([01]\d|2[0-3]):([0-5]\d)$/,
    },
    startAt: {
      type: Date,
      required: true,
      index: true,
    },
    endAt: {
      type: Date,
      required: true,
      index: true,
    },
    slotLocks: {
      type: [String],
      default: [],
    },
    status: {
      type: String,
      enum: [
        "PENDING",
        "CONFIRMED",
        "IN_SERVICE",
        "COMPLETED",
        "CANCELLED",
        "NO_SHOW",
      ],
      default: "CONFIRMED",
      index: true,
    },
    source: {
      type: String,
      enum: ["ONLINE_BOOKING", "WALK_IN", "PHONE_BOOKING"],
      default: "ONLINE_BOOKING",
      index: true,
    },
    price: {
      type: Number,
      required: [true, "Price is required"],
      min: 0,
    },
    notes: {
      type: String,
      maxlength: [1000, "Notes cannot exceed 1000 characters"],
    },
    confirmationSentAt: {
      type: Date,
    },
    reminderSentAt: {
      type: Date,
    },
    followupSentAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

// Atomic anti-double-booking unique multikey index
// Guarantees zero interval overlap for active appointments (PENDING, CONFIRMED, IN_SERVICE)
AppointmentSchema.index(
  { slotLocks: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["PENDING", "CONFIRMED", "IN_SERVICE"] },
      slotLocks: { $exists: true, $gt: [] },
    },
  }
);

AppointmentSchema.index({ date: 1, status: 1 });
AppointmentSchema.index({ customerId: 1, startAt: -1 });

export const Appointment: Model<IAppointmentDocument> =
  mongoose.models.Appointment ||
  mongoose.model<IAppointmentDocument>("Appointment", AppointmentSchema);

export default Appointment;
