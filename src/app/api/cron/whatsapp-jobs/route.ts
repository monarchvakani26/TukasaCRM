import { NextRequest, NextResponse } from "next/server";
import { processDueWhatsAppJobs } from "@/lib/whatsapp/scheduler";

export const dynamic = "force-dynamic";

/**
 * Endpoint for automated cron triggers (Hostinger Cron, Cloudflare Workers, cron-job.org).
 * Supported HTTP methods: GET and POST.
 * Authentication: Authorization: Bearer <CRON_SECRET> OR ?token=<CRON_SECRET>
 */
export async function GET(req: NextRequest) {
  return handleCronExecution(req);
}

export async function POST(req: NextRequest) {
  return handleCronExecution(req);
}

async function handleCronExecution(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    const authHeader = req.headers.get("authorization");
    const queryToken = req.nextUrl.searchParams.get("token");

    const isProduction = process.env.NODE_ENV === "production";

    // 1. Production Security: CRON_SECRET is strictly mandatory
    if (isProduction && !cronSecret) {
      console.error(
        "CRITICAL: CRON_SECRET environment variable is missing in production environment."
      );
      return NextResponse.json(
        {
          success: false,
          error: "Server configuration error: CRON_SECRET is not configured.",
        },
        { status: 500 }
      );
    }

    // 2. Secret Verification
    if (cronSecret) {
      const isBearerValid = authHeader === `Bearer ${cronSecret}`;
      const isQueryValid = queryToken === cronSecret;

      if (!isBearerValid && !isQueryValid) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Unauthorized cron execution. Provide valid Bearer token or token query parameter.",
          },
          { status: 401 }
        );
      }
    } else {
      console.warn(
        "[DEV ONLY] CRON_SECRET is not set; allowing local development execution."
      );
    }

    // 3. Bounded Execution Limits
    const batchSize = Math.min(
      50,
      Math.max(1, parseInt(req.nextUrl.searchParams.get("batch") || "20", 10))
    );
    const workerId = `cron_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const result = await processDueWhatsAppJobs({
      workerId,
      batchSize,
    });

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      workerId,
      batchSize,
      result,
    });
  } catch (error: any) {
    console.error("Cron WhatsApp worker execution error:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Failed to execute cron worker",
      },
      { status: 500 }
    );
  }
}
