import { NextRequest, NextResponse } from "next/server";
import { evaluateRetentionAutomations } from "@/lib/retention/retention-evaluator";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/retention-evaluator
 * POST /api/cron/retention-evaluator
 *
 * Automated cron trigger for daily customer retention evaluations (09:30 Asia/Kolkata).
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

    // 3. Execution
    const summary = await evaluateRetentionAutomations({
      evalDate: new Date(),
    });

    return NextResponse.json({
      success: true,
      ...summary,
    });
  } catch (error: any) {
    console.error("[Retention Evaluator Cron Error]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Internal server error during retention evaluation",
      },
      { status: 500 }
    );
  }
}
