import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Invoice } from "@/lib/db/models/Invoice";
import { Customer } from "@/lib/db/models/Customer";
import { Appointment } from "@/lib/db/models/Appointment";
import { requireAuthUser } from "@/lib/auth/permissions";
import { renderToBuffer } from "@react-pdf/renderer";
import { InvoicePdfDocument } from "@/lib/pdf/invoice-pdf-document";
import React from "react";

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
      return NextResponse.json(
        { success: false, error: "Invoice ID is required" },
        { status: 400 }
      );
    }

    const invoice = await Invoice.findById(invoiceId)
      .populate({ path: "customerId", model: Customer, select: "name phone email address" })
      .populate({ path: "appointmentId", model: Appointment, select: "bookingReference" })
      .lean();

    if (!invoice) {
      return NextResponse.json(
        { success: false, error: "Invoice not found" },
        { status: 404 }
      );
    }

    const customer = invoice.customerId as any;
    const appointment = invoice.appointmentId as any;

    const pdfData = {
      invoiceNumber: invoice.invoiceNumber,
      customer: {
        name: customer?.name || "Walk-In Customer",
        phone: customer?.phone || "",
        email: customer?.email || "",
        address: customer?.address || "",
      },
      appointmentReference: appointment?.bookingReference || null,
      items: invoice.items.map((it) => ({
        description: it.description,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        amount: it.amount,
      })),
      subtotal: invoice.subtotal,
      discount: invoice.discount,
      taxRate: invoice.taxRate,
      taxAmount: invoice.taxAmount,
      total: invoice.total,
      paidAmount: invoice.paidAmount,
      balanceAmount: invoice.balanceAmount,
      paymentStatus: invoice.paymentStatus,
      paymentMethod: invoice.paymentMethod,
      createdAt: invoice.createdAt.toISOString(),
      notes: invoice.notes,
    };

    // Render PDF to buffer
    const pdfBuffer = await renderToBuffer(
      React.createElement(InvoicePdfDocument, { invoice: pdfData }) as any
    );

    return new Response(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="Invoice-${invoice.invoiceNumber}.pdf"`,
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
      },
    });
  } catch (error: any) {
    console.error("PDF generation error:", error);
    if (error.message?.includes("FORBIDDEN")) {
      return NextResponse.json(
        { success: false, error: "Forbidden" },
        { status: 403 }
      );
    }
    if (error.message?.includes("UNAUTHORIZED")) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 401 }
      );
    }
    return NextResponse.json(
      { success: false, error: "Failed to generate PDF invoice" },
      { status: 500 }
    );
  }
}
