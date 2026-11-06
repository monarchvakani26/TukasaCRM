import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Invoice } from "@/lib/db/models/Invoice";
import { Customer } from "@/lib/db/models/Customer";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { sendWhatsAppTemplateMessage } from "@/lib/whatsapp/client";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const invoiceId = params.id;
    const invoice = await Invoice.findById(invoiceId);

    if (!invoice) {
      return apiError("Invoice not found", "NOT_FOUND", 404);
    }

    const customer = await Customer.findById(invoice.customerId);
    if (!customer || !customer.phone) {
      return apiError(
        "Customer has no valid mobile number for WhatsApp delivery",
        "PHONE_REQUIRED",
        400
      );
    }

    const idempotencyKey = `manual_receipt_${invoice.invoiceNumber}_${Date.now()}`;

    const sendResult = await sendWhatsAppTemplateMessage({
      recipientPhone: customer.phone,
      templateName: "invoice_receipt",
      customerId: customer._id.toString(),
      invoiceId: invoice._id.toString(),
      idempotencyKey,
      parameters: {
        customerName: customer.name || "Customer",
        invoiceNumber: invoice.invoiceNumber,
        totalAmount: invoice.total,
        paymentMode: invoice.paymentMethod || "UPI",
        balanceAmount: invoice.balanceAmount,
      },
    });

    if (sendResult.success) {
      invoice.receiptSentAt = new Date();
      await invoice.save();

      return apiSuccess({
        success: true,
        receiptSentAt: invoice.receiptSentAt.toISOString(),
        message: `WhatsApp receipt sent to +91 ${customer.phone}`,
      });
    } else {
      return apiError(
        sendResult.error || "Failed to deliver WhatsApp receipt",
        "WHATSAPP_SEND_FAILED",
        502
      );
    }
  } catch (error: any) {
    console.error("Error sending manual WhatsApp receipt:", error);
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to send WhatsApp receipt", "SERVER_ERROR", 500);
  }
}

