import mongoose, { Schema, Model, Document } from "mongoose";
import crypto from "crypto";
import {
  IInvoiceItem,
  PaymentStatus,
  PaymentMethod,
  IInvoicePayment,
  IInvoiceAudit,
} from "@/types/models";

export interface IInvoiceDocument extends Document {
  invoiceNumber: string;
  appointmentId?: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  items: IInvoiceItem[];
  subtotal: number;
  discount: number;
  discountType: "FLAT" | "PERCENTAGE";
  discountValue: number;
  membershipId?: mongoose.Types.ObjectId;
  membershipRedemptionId?: mongoose.Types.ObjectId;
  membershipDiscountAmount?: number;
  billingTransactionId?: string;
  taxRate: number;
  taxAmount: number;
  total: number;
  paidAmount: number;
  balanceAmount: number;
  paymentStatus: PaymentStatus;
  paymentMethod?: PaymentMethod;
  payments: IInvoicePayment[];
  auditLog: IInvoiceAudit[];
  notes?: string;
  secureAccessToken: string;
  tokenRevokedAt?: Date;
  receiptSentAt?: Date;
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const InvoiceItemSchema = new Schema<IInvoiceItem>(
  {
    description: {
      type: String,
      required: [true, "Item description is required"],
      trim: true,
    },
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: "Service",
    },
    quantity: {
      type: Number,
      required: true,
      default: 1,
      min: [1, "Quantity must be at least 1"],
    },
    unitPrice: {
      type: Number,
      required: true,
      min: [0, "Unit price cannot be negative"],
    },
    amount: {
      type: Number,
      required: true,
      min: [0, "Amount cannot be negative"],
    },
  },
  { _id: false }
);

const InvoicePaymentSchema = new Schema<IInvoicePayment>(
  {
    amount: {
      type: Number,
      required: true,
      min: [0.01, "Payment amount must be greater than 0"],
    },
    method: {
      type: String,
      enum: ["UPI", "CASH", "CARD", "ONLINE"],
      required: true,
    },
    note: {
      type: String,
      trim: true,
    },
    recordedAt: {
      type: Date,
      default: Date.now,
    },
    recordedBy: {
      type: String,
      trim: true,
    },
  },
  { _id: false }
);

const InvoiceAuditSchema = new Schema<IInvoiceAudit>(
  {
    action: {
      type: String,
      required: true,
    },
    by: {
      type: String,
      required: true,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
    details: {
      type: String,
    },
  },
  { _id: false }
);

const InvoiceSchema = new Schema<IInvoiceDocument>(
  {
    invoiceNumber: {
      type: String,
      required: [true, "Invoice number is required"],
      unique: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    appointmentId: {
      type: Schema.Types.ObjectId,
      ref: "Appointment",
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: [true, "Customer is required"],
      index: true,
    },
    items: {
      type: [InvoiceItemSchema],
      required: [true, "Invoice must contain at least one line item"],
      validate: [
        (v: IInvoiceItem[]) => Array.isArray(v) && v.length > 0,
        "Invoice items cannot be empty",
      ],
    },
    subtotal: {
      type: Number,
      required: true,
      min: 0,
    },
    discount: {
      type: Number,
      default: 0,
      min: 0,
    },
    discountType: {
      type: String,
      enum: ["FLAT", "PERCENTAGE"],
      default: "FLAT",
    },
    discountValue: {
      type: Number,
      default: 0,
      min: 0,
    },
    membershipId: {
      type: Schema.Types.ObjectId,
      ref: "CustomerMembership",
    },
    membershipRedemptionId: {
      type: Schema.Types.ObjectId,
      ref: "MembershipRedemption",
    },
    membershipDiscountAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    billingTransactionId: {
      type: String,
      trim: true,
    },
    taxRate: {
      type: Number,
      default: 0,
      min: 0,
    },
    taxAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    total: {
      type: Number,
      required: true,
      min: 0,
    },
    paidAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    balanceAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    paymentStatus: {
      type: String,
      enum: ["PAID", "PARTIALLY_PAID", "UNPAID", "REFUNDED", "PENDING"],
      default: "UNPAID",
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: ["UPI", "CASH", "CARD", "ONLINE"],
    },
    payments: {
      type: [InvoicePaymentSchema],
      default: [],
    },
    auditLog: {
      type: [InvoiceAuditSchema],
      default: [],
    },
    notes: {
      type: String,
      maxlength: [1000, "Notes cannot exceed 1000 characters"],
    },
    secureAccessToken: {
      type: String,
      unique: true,
      index: true,
      default: () => crypto.randomBytes(24).toString("hex"),
    },
    tokenRevokedAt: {
      type: Date,
    },
    receiptSentAt: {
      type: Date,
    },
    paidAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

// Prevent duplicate active invoices for the same appointment
InvoiceSchema.index(
  { appointmentId: 1 },
  {
    unique: true,
    sparse: true,
  }
);

InvoiceSchema.index({ customerId: 1, createdAt: -1 });

export const Invoice: Model<IInvoiceDocument> =
  mongoose.models.Invoice ||
  mongoose.model<IInvoiceDocument>("Invoice", InvoiceSchema);

export default Invoice;
