import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Invoice } from "@/lib/db/models/Invoice";
import { Customer } from "@/lib/db/models/Customer";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { toPaise, toRupees } from "@/lib/money";
import { z } from "zod";

export const dynamic = "force-dynamic";

const CollectPaymentSchema = z.object({
  amount: z.number().min(0.01, "Payment amount must be greater than zero"),
  method: z.enum(["UPI", "CASH", "CARD", "ONLINE"]),
  note: z.string().max(500).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const invoiceId = params?.id;
    if (!invoiceId) {
      return apiError("Invoice ID is required", "BAD_REQUEST", 400);
    }

    const body = await req.json().catch(() => null);
    const parsed = CollectPaymentSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "Invalid payment parameters",
        "VALIDATION_ERROR",
        400,
        parsed.error.format()
      );
    }

    const { amount, method, note } = parsed.data;

    const invoice = await Invoice.findById(invoiceId);
    if (!invoice) {
      return apiError("Invoice not found", "NOT_FOUND", 404);
    }

    if (invoice.paymentStatus === "PAID") {
      return apiError("Invoice is already fully paid", "ALREADY_PAID", 400);
    }

    if (invoice.paymentStatus === "REFUNDED") {
      return apiError("Cannot record payments on a refunded invoice", "INVALID_STATUS", 400);
    }

    // Precise integer-paise calculations
    const totalPaise = toPaise(invoice.total);
    const existingPaidPaise = toPaise(invoice.paidAmount);
    const remainingBalancePaise = Math.max(0, totalPaise - existingPaidPaise);

    const paymentAmountPaise = toPaise(amount);

    if (paymentAmountPaise > remainingBalancePaise) {
      return apiError(
        `Payment amount (₹${amount}) exceeds remaining balance of ₹${toRupees(remainingBalancePaise)}`,
        "EXCEEDS_BALANCE",
        400
      );
    }

    const newPaidPaise = existingPaidPaise + paymentAmountPaise;
    const newBalancePaise = Math.max(0, totalPaise - newPaidPaise);
    const newStatus = newPaidPaise >= totalPaise ? "PAID" : "PARTIALLY_PAID";

    const paymentEntry = {
      amount: toRupees(paymentAmountPaise),
      method,
      note: note?.trim() || undefined,
      recordedAt: new Date(),
      recordedBy: user.name || user.email || "Salon Reception",
    };

    const auditEntry = {
      action: "PAYMENT_RECORDED",
      by: user.name || user.email || "Salon Staff",
      timestamp: new Date(),
      details: `Collected ₹${paymentEntry.amount} via ${method}. Outstanding: ₹${toRupees(newBalancePaise)}`,
    };

    invoice.payments.push(paymentEntry as any);
    invoice.auditLog.push(auditEntry as any);
    invoice.paidAmount = toRupees(newPaidPaise);
    invoice.balanceAmount = toRupees(newBalancePaise);
    invoice.paymentStatus = newStatus;
    invoice.paymentMethod = method;

    if (newStatus === "PAID") {
      invoice.paidAt = new Date();
    }

    await invoice.save();

    // Update customer spend
    await Customer.updateOne(
      { _id: invoice.customerId },
      {
        $inc: { totalSpend: paymentEntry.amount },
        $set: { lastVisitAt: new Date() },
      }
    );

    return apiSuccess({
      id: invoice._id.toString(),
      invoiceNumber: invoice.invoiceNumber,
      paidAmount: invoice.paidAmount,
      balanceAmount: invoice.balanceAmount,
      paymentStatus: invoice.paymentStatus,
      recordedPayment: paymentEntry,
      message: `Payment of ₹${paymentEntry.amount} recorded successfully.`,
    });
  } catch (error: any) {
    console.error("Collect payment error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized", "FORBIDDEN", 403);
    }
    return apiError("Failed to record payment", "SERVER_ERROR", 500);
  }
}

