import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { retryWhatsAppMessage } from "@/lib/whatsapp/client";
import { apiSuccess, apiError, checkRateLimitAsync } from "@/lib/api-response";
import { z } from "zod";

export const dynamic = "force-dynamic";

const RetrySchema = z.object({
  logId: z.string().min(1, "Message Log ID is required"),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser(["OWNER", "RECEPTIONIST"]);

    // Rate limit: 15 retries per minute per user/IP
    const rl = await checkRateLimitAsync(req, 15, 60 * 1000);
    if (!rl.isAllowed) {
      return apiError(
        "WhatsApp retry limit reached (15/min). Please wait a moment.",
        "RATE_LIMIT_EXCEEDED",
        429,
        undefined,
        rl.headers
      );
    }

    const body = await req.json();
    const parsed = RetrySchema.safeParse(body);
    if (!parsed.success) {
      return apiError(
        parsed.error.errors[0]?.message || "Invalid input",
        "VALIDATION_ERROR",
        400
      );
    }

    const { logId } = parsed.data;
    const result = await retryWhatsAppMessage(logId);

    return apiSuccess({
      ...result,
      message: "Message retry executed",
    });
  } catch (error: any) {
    console.error("WhatsApp retry error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to retry messages", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to retry message", "SERVER_ERROR", 500);
  }
}

