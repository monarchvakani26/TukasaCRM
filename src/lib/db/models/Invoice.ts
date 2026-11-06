import mongoose, { Schema, Model, Document } from "mongoose";
import { IInvoiceItem, PaymentStatus, PaymentMethod } from "@/types/models";

export interface IInvoiceDocument extends Document {
  invoiceNumber: string;
  appointmentId?: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  items: IInvoiceItem[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paymentStatus: PaymentStatus;
  paymentMethod?: PaymentMethod;
  notes?: string;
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
      sparse: true,
      index: true,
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
    tax: {
      type: Number,
      default: 0,
      min: 0,
    },
    total: {
      type: Number,
      required: true,
      min: 0,
    },
    paymentStatus: {
      type: String,
      enum: ["PENDING", "PAID", "PARTIAL", "REFUNDED"],
      default: "PENDING",
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: ["UPI", "CASH", "CARD", "ONLINE"],
    },
    notes: {
      type: String,
      maxlength: [1000, "Notes cannot exceed 1000 characters"],
    },
    paidAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

InvoiceSchema.index({ customerId: 1, createdAt: -1 });
InvoiceSchema.index({ paymentStatus: 1, createdAt: -1 });

export const Invoice: Model<IInvoiceDocument> =
  mongoose.models.Invoice ||
  mongoose.model<IInvoiceDocument>("Invoice", InvoiceSchema);

export default Invoice;

