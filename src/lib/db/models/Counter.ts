import mongoose, { Schema, Model, Document } from "mongoose";

export interface ICounterDocument extends Document<string> {
  _id: string;
  seq: number;
}

const CounterSchema = new Schema<ICounterDocument>({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

export const Counter: Model<ICounterDocument> =
  mongoose.models.Counter ||
  mongoose.model<ICounterDocument>("Counter", CounterSchema);

/**
 * Concurrency-safe atomic invoice number generator.
 * Uses MongoDB findByIdAndUpdate with $inc for 100% serializable sequential counting.
 * Output format: INV-YYYYMM-0001
 */
export async function getNextInvoiceNumber(): Promise<string> {
  const now = new Date();
  const yearMonth = `${now.getFullYear()}${(now.getMonth() + 1).toString().padStart(2, "0")}`;
  const counterId = `invoice_${yearMonth}`;

  const counter = await Counter.findByIdAndUpdate(
    counterId,
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );

  const seq = counter?.seq || 1;
  return `INV-${yearMonth}-${seq.toString().padStart(4, "0")}`;
}

/**
 * Concurrency-safe sequential membership number generator.
 * Output format: TUK-MEM-YYYYMM-0001
 */
export async function getNextMembershipNumber(): Promise<string> {
  const now = new Date();
  const yearMonth = `${now.getFullYear()}${(now.getMonth() + 1).toString().padStart(2, "0")}`;
  const counterId = `membership_${yearMonth}`;

  const counter = await Counter.findByIdAndUpdate(
    counterId,
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );

  const seq = counter?.seq || 1;
  return `TUK-MEM-${yearMonth}-${seq.toString().padStart(4, "0")}`;
}

export default Counter;
