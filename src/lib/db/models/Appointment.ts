import mongoose, { Schema, Model, Document } from "mongoose";
import { AppointmentStatus, AppointmentSource, ServiceCategory } from "@/types/models";

export interface IAppointmentServiceItemDoc {
  serviceId: mongoose.Types.ObjectId;
  slug?: string;
  name: string;
  category?: ServiceCategory;
  durationMinutes: number;
  bufferTimeMinutes: number;
  price: number;
  priceFrom?: boolean;
}

export interface IAppointmentAddOnItemDoc {
  serviceId?: mongoose.Types.ObjectId;
  slug?: string;
  name: string;
  durationMinutes: number;
  price: number;
}

export interface IAppointmentDocument extends Document {
  bookingReference: string;
  customerId: mongoose.Types.ObjectId;
  serviceId: mongoose.Types.ObjectId;
  services?: IAppointmentServiceItemDoc[];
  addOns?: IAppointmentAddOnItemDoc[];
  serviceDurationMinutes?: number;
  bufferTimeMinutes?: number;
  totalDurationMinutes?: number;
  totalAmount?: number;
  occupiedEndAt?: Date;
  staffId?: mongoose.Types.ObjectId;
  date: string; // "YYYY-MM-DD"
  startTime: string; // "10:00"
  endTime: string; // "10:45"
  startAt: Date;
  endAt: Date;
  slotLocks: string[]; // Discrete 5-minute aligned interval lock tokens for atomic anti-double booking
  status: AppointmentStatus;
  source: AppointmentSource;
  price: number;
  notes?: string;
  idempotencyKey?: string;
  publicTokenHash?: string;
  whatsappOptIn?: boolean;
  confirmationSentAt?: Date;
  reminderSentAt?: Date;
  followupSentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Generate discrete 5-minute aligned slot lock tokens for a given time interval.
 * Snapping to fixed 5-minute grid boundaries prevents staggered bookings (e.g. 10:20 vs 10:00)
 * from bypassing MongoDB's unique multikey index on `slotLocks`.
 */
export function generateSlotLockTokens(
  date: string,
  resourceId: string,
  startTime: string,
  endTime: string
): string[] {
  const [startH, startM] = startTime.split(":").map(Number);
  const [endH, endM] = endTime.split(":").map(Number);

  const intervalMinutes = 5;
  let currentMinutes = Math.floor((startH * 60 + startM) / intervalMinutes) * intervalMinutes;
  const endMinutes = endH * 60 + endM;

  const tokens: string[] = [];

  while (currentMinutes < endMinutes) {
    const h = Math.floor(currentMinutes / 60);
    const m = currentMinutes % 60;
    const timeToken = `${h.toString().padStart(2, "0")}:${m
      .toString()
      .padStart(2, "0")}`;
    tokens.push(`${date}_${resourceId}_${timeToken}`);
    currentMinutes += intervalMinutes;
  }

  return tokens;
}

const AppointmentServiceItemSchema = new Schema<IAppointmentServiceItemDoc>(
  {
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: "Service",
      required: true,
    },
    slug: {
      type: String,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      trim: true,
    },
    durationMinutes: {
      type: Number,
      required: true,
      min: 1,
    },
    bufferTimeMinutes: {
      type: Number,
      default: 0,
      min: 0,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    priceFrom: {
      type: Boolean,
      default: false,
    },
  },
  { _id: false }
);

const AppointmentAddOnItemSchema = new Schema<IAppointmentAddOnItemDoc>(
  {
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: "Service",
    },
    slug: {
      type: String,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    durationMinutes: {
      type: Number,
      required: true,
      min: 0,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  { _id: false }
);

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
    services: {
      type: [AppointmentServiceItemSchema],
      default: undefined,
    },
    addOns: {
      type: [AppointmentAddOnItemSchema],
      default: undefined,
    },
    serviceDurationMinutes: {
      type: Number,
      min: 0,
    },
    bufferTimeMinutes: {
      type: Number,
      min: 0,
    },
    totalDurationMinutes: {
      type: Number,
      min: 0,
    },
    totalAmount: {
      type: Number,
      min: 0,
    },
    occupiedEndAt: {
      type: Date,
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
    idempotencyKey: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
    },
    publicTokenHash: {
      type: String,
      select: false,
    },
    whatsappOptIn: {
      type: Boolean,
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
