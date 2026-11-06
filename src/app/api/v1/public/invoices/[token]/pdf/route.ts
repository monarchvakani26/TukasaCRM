import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Invoice } from "@/lib/db/models/Invoice";
import { Customer } from "@/lib/db/models/Customer";
import { Appointment } from "@/lib/db/models/Appointment";
import { renderToBuffer } from "@react-pdf/renderer";
import { InvoicePdfDocument } from "@/lib/pdf/invoice-pdf-document";
import React from "react";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: { token: string } }
) {
  try {
    await connectToDatabase();

    const token = params?.token;
    if (!token || token.length < 16) {
      return NextResponse.json(
        { success: false, error: "Invalid invoice access token" },
        { status: 400 }
      );
    }

    const invoice = await Invoice.findOne({ secureAccessToken: token })
      .populate({ path: "customerId", model: Customer, select: "name phone email address" })
      .populate({ path: "appointmentId", model: Appointment, select: "bookingReference" })
      .lean();

    if (!invoice) {
      return NextResponse.json(
        { success: false, error: "Invoice not found or link has expired" },
        { status: 404 }
      );
    }

    if (invoice.tokenRevokedAt) {
      return NextResponse.json(
        {
          success: false,
          error:
            "This invoice access link has been revoked or rotated. Please request an updated receipt from Tukasa Salon.",
        },
        { status: 410 }
      );
    }

    const customer = invoice.customerId as any;
    const appointment = invoice.appointmentId as any;

    const pdfData = {
      invoiceNumber: invoice.invoiceNumber,
      customer: {
        name: customer?.name || "Valued Client",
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
      discountType: invoice.discountType,
      discountValue: invoice.discountValue,
      taxRate: invoice.taxRate,
      taxAmount: invoice.taxAmount,
      total: invoice.total,
      paidAmount: invoice.paidAmount,
      balanceAmount: invoice.balanceAmount,
      paymentStatus: invoice.paymentStatus,
      paymentMethod: invoice.paymentMethod,
      payments: (invoice.payments || []).map((p) => ({
        amount: p.amount,
        method: p.method,
        note: p.note,
        recordedAt: p.recordedAt ? new Date(p.recordedAt).toISOString() : "",
      })),
      notes: invoice.notes,
      paidAt: invoice.paidAt ? new Date(invoice.paidAt).toISOString() : null,
      createdAt: new Date(invoice.createdAt).toISOString(),
    };

    const pdfBuffer = await renderToBuffer(
      React.createElement(InvoicePdfDocument, { invoice: pdfData }) as any
    );

    return new Response(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="Invoice-${invoice.invoiceNumber}.pdf"`,
        "Cache-Control": "private, no-cache, no-store, must-revalidate",
        Pragma: "no-cache",
        Expires: "0",
      },
    });
  } catch (error: any) {
    console.error("Public invoice PDF generation error:", error);
    return NextResponse.json(
      { success: false, error: "Failed to generate invoice PDF" },
      { status: 500 }
    );
  }
}
