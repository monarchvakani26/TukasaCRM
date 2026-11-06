import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Invoice } from "@/lib/db/models/Invoice";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import crypto from "crypto";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const invoice = await Invoice.findById(params.id);
    if (!invoice) {
      return apiError("Invoice not found", "NOT_FOUND", 404);
    }

    const previousToken = invoice.secureAccessToken;
    const newToken = crypto.randomBytes(24).toString("hex");

    invoice.secureAccessToken = newToken;
    invoice.tokenRevokedAt = undefined;
    invoice.auditLog.push({
      action: "TOKEN_ROTATED",
      by: user.name || user.email || "System User",
      timestamp: new Date(),
      details: "Invoice public access token was rotated. Previous link has been invalidated.",
    });

    await invoice.save();

    return apiSuccess({
      success: true,
      invoiceId: invoice._id.toString(),
      invoiceNumber: invoice.invoiceNumber,
      newAccessToken: newToken,
      publicReceiptUrl: `/api/v1/public/invoices/${newToken}/pdf`,
      message: "Invoice access token rotated successfully. Previous link has been invalidated.",
    });
  } catch (error: any) {
    console.error("Token rotation error:", error);
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to rotate invoice token", "SERVER_ERROR", 500);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const invoice = await Invoice.findById(params.id);
    if (!invoice) {
      return apiError("Invoice not found", "NOT_FOUND", 404);
    }

    invoice.tokenRevokedAt = new Date();
    invoice.auditLog.push({
      action: "TOKEN_REVOKED",
      by: user.name || user.email || "System User",
      timestamp: new Date(),
      details: "Invoice public access link was explicitly revoked by Owner.",
    });

    await invoice.save();

    return apiSuccess({
      success: true,
      message: "Invoice public access link revoked successfully.",
    });
  } catch (error: any) {
    console.error("Token revocation error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only salon owners can revoke invoice tokens", "FORBIDDEN", 403);
    }
    return apiError("Failed to revoke invoice token", "SERVER_ERROR", 500);
  }
}
