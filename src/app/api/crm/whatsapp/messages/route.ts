import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { connectToDatabase } from "@/lib/db/mongodb";
import { WhatsAppMessageLog } from "@/lib/db/models/WhatsAppMessageLog";
import { Customer } from "@/lib/db/models/Customer";
import { apiSuccess, apiError } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const { searchParams } = new URL(req.url);
    const page = parseInt(searchParams.get("page") || "1", 10);
    const limit = parseInt(searchParams.get("limit") || "15", 10);
    const status = searchParams.get("status");
    const direction = searchParams.get("direction");
    const search = searchParams.get("search")?.trim();

    const query: any = {};

    if (status && status !== "ALL") {
      query.status = status;
    }

    if (direction && direction !== "ALL") {
      query.direction = direction;
    }

    if (search) {
      // Find matching customer IDs by name or phone
      const matchedCustomers = await Customer.find({
        $or: [
          { name: { $regex: search, $options: "i" } },
          { phone: { $regex: search, $options: "i" } },
        ],
      })
        .select("_id")
        .limit(20)
        .lean();

      const customerIds = matchedCustomers.map((c) => c._id);

      query.$or = [
        { recipientPhone: { $regex: search, $options: "i" } },
        { templateName: { $regex: search, $options: "i" } },
        { metaMessageId: { $regex: search, $options: "i" } },
        { customerId: { $in: customerIds } },
      ];
    }

    const skip = (page - 1) * limit;

    const [logs, totalCount] = await Promise.all([
      WhatsAppMessageLog.find(query)
        .populate({ path: "customerId", model: Customer, select: "name phone whatsappConsent" })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      WhatsAppMessageLog.countDocuments(query),
    ]);

    const formatted = logs.map((log: any) => {
      const customer = log.customerId;
      return {
        id: log._id.toString(),
        recipientPhone: log.recipientPhone,
        customerName: customer?.name || "Walk-In Client",
        customerConsent: customer?.whatsappConsent || "UNKNOWN",
        direction: log.direction,
        messageType: log.messageType,
        templateName: log.templateName || "custom_text",
        parameters: log.parameters,
        bodyText: log.bodyText,
        status: log.status,
        metaMessageId: log.metaMessageId || null,
        error: log.error || null,
        retryCount: log.retryCount || 0,
        sentAt: log.sentAt ? log.sentAt.toISOString() : null,
        deliveredAt: log.deliveredAt ? log.deliveredAt.toISOString() : null,
        readAt: log.readAt ? log.readAt.toISOString() : null,
        failedAt: log.failedAt ? log.failedAt.toISOString() : null,
        createdAt: log.createdAt.toISOString(),
      };
    });

    return apiSuccess({
      messages: formatted,
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit) || 1,
      },
    });
  } catch (error: any) {
    console.error("WhatsApp messages list error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to view WhatsApp logs", "FORBIDDEN", 403);
    }
    return apiError("Failed to fetch WhatsApp logs", "SERVER_ERROR", 500);
  }
}

