import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Invoice } from "@/lib/db/models/Invoice";
import { Customer } from "@/lib/db/models/Customer";
import { Appointment } from "@/lib/db/models/Appointment";
import { Service } from "@/lib/db/models/Service";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const invoiceId = params?.id;
    if (!invoiceId) {
      return apiError("Invoice ID is required", "BAD_REQUEST", 400);
    }

    const invoice = await Invoice.findById(invoiceId)
      .populate({ path: "customerId", model: Customer, select: "name phone email address" })
      .populate({
        path: "appointmentId",
        model: Appointment,
        select: "bookingReference date startTime endTime",
      })
      .lean();

    if (!invoice) {
      return apiError("Invoice not found", "NOT_FOUND", 404);
    }

    const customer = invoice.customerId as any;
    const appointment = invoice.appointmentId as any;

    return apiSuccess({
      invoice: {
        id: invoice._id.toString(),
        invoiceNumber: invoice.invoiceNumber,
        customer: {
          id: customer?._id?.toString() || "",
          name: customer?.name || "Walk-In Customer",
          phone: customer?.phone || "",
          email: customer?.email || "",
          address: customer?.address || "",
        },
        appointment: appointment
          ? {
              reference: appointment.bookingReference,
              date: appointment.date,
              time: `${appointment.startTime} - ${appointment.endTime}`,
            }
          : null,
        items: invoice.items,
        subtotal: invoice.subtotal,
        discount: invoice.discount,
        discountType: invoice.discountType,
        discountValue: invoice.discountValue,
        taxRate: invoice.taxRate,
        taxAmount: invoice.taxAmount,
        total: invoice.total,
        paidAmount: invoice.paidAmount,
        balanceAmount: invoice.balanceAmount,
        paymentStatus: invoice.paymentStatus,
        paymentMethod: invoice.paymentMethod || "UNSPECIFIED",
        payments: invoice.payments || [],
        auditLog: invoice.auditLog || [],
        paidAt: invoice.paidAt ? invoice.paidAt.toISOString() : null,
        notes: invoice.notes || "",
        createdAt: invoice.createdAt.toISOString(),
      },
    });
  } catch (error: any) {
    console.error("Get invoice error:", error);
    if (error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to view invoice details", "FORBIDDEN", 403);
    }
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Authentication required", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to fetch invoice details", "SERVER_ERROR", 500);
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const authUser = await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const invoiceId = params?.id;
    const body = await req.json().catch(() => null);

    if (body?.paymentStatus === "REFUNDED" && authUser.role !== "OWNER") {
      return apiError("Only Salon Owners can process invoice refunds", "FORBIDDEN", 403);
    }

    const invoice = await Invoice.findById(invoiceId);
    if (!invoice) {
      return apiError("Invoice not found", "NOT_FOUND", 404);
    }

    if (body.paymentStatus) {
      const prevStatus = invoice.paymentStatus;
      invoice.paymentStatus = body.paymentStatus;

      if (body.paymentStatus === "PAID" && prevStatus !== "PAID") {
        invoice.paidAt = new Date();
        invoice.paymentMethod = body.paymentMethod || invoice.paymentMethod || "UPI";

        // Update customer totalSpend
        await Customer.updateOne(
          { _id: invoice.customerId },
          {
            $inc: { totalSpend: invoice.total },
            $set: { lastVisitAt: new Date() },
          }
        );
      }
    }

    if (body.notes !== undefined) {
      invoice.notes = body.notes;
    }

    await invoice.save();

    return apiSuccess({
      id: invoice._id.toString(),
      paymentStatus: invoice.paymentStatus,
      paymentMethod: invoice.paymentMethod,
      paidAt: invoice.paidAt,
      message: "Invoice updated successfully",
    });
  } catch (error: any) {
    console.error("Update invoice error:", error);
    if (error.message?.includes("FORBIDDEN")) {
      return apiError("Forbidden", "FORBIDDEN", 403);
    }
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to update invoice", "SERVER_ERROR", 500);
  }
}
