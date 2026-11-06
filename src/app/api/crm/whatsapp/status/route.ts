import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { connectToDatabase } from "@/lib/db/mongodb";
import { WhatsAppMessageLog } from "@/lib/db/models/WhatsAppMessageLog";
import { getSafeWhatsAppStatus } from "@/config/whatsapp";
import { apiSuccess, apiError } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const safeStatus = getSafeWhatsAppStatus();

    // Query aggregate statistics
    const [totalSent, totalDelivered, totalRead, totalFailed, totalInbound] =
      await Promise.all([
        WhatsAppMessageLog.countDocuments({ status: "SENT", direction: "OUTBOUND" }),
        WhatsAppMessageLog.countDocuments({ status: "DELIVERED", direction: "OUTBOUND" }),
        WhatsAppMessageLog.countDocuments({ status: "READ", direction: "OUTBOUND" }),
        WhatsAppMessageLog.countDocuments({ status: "FAILED" }),
        WhatsAppMessageLog.countDocuments({ direction: "INBOUND" }),
      ]);

    const totalOutbound = totalSent + totalDelivered + totalRead;

    return apiSuccess({
      status: safeStatus,
      statistics: {
        totalOutbound,
        totalDelivered,
        totalRead,
        totalFailed,
        totalInbound,
        deliveryRate:
          totalOutbound > 0
            ? Math.round(((totalDelivered + totalRead) / totalOutbound) * 100)
            : 100,
      },
    });
  } catch (error: any) {
    console.error("WhatsApp status error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to view WhatsApp configuration", "FORBIDDEN", 403);
    }
    return apiError("Failed to fetch WhatsApp status", "SERVER_ERROR", 500);
  }
}

