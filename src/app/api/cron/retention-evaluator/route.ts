import { NextRequest, NextResponse } from "next/server";
import { verifyCronBearerAuth } from "@/lib/auth/cron-auth";
import { evaluateRetentionAutomations } from "@/lib/retention/retention-evaluator";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/retention-evaluator
 * POST /api/cron/retention-evaluator
 *
 * Automated cron trigger for daily customer retention evaluations (09:30 Asia/Kolkata).
 * Authentication: Authorization: Bearer <CRON_SECRET> only.
 */
export async function GET(req: NextRequest) {
  return handleCronExecution(req);
}

export async function POST(req: NextRequest) {
  return handleCronExecution(req);
}

async function handleCronExecution(req: NextRequest) {
  try {
    const authError = verifyCronBearerAuth(req);
    if (authError) return authError;

    const summary = await evaluateRetentionAutomations({
      evalDate: new Date(),
    });

    return NextResponse.json({
      success: true,
      ...summary,
    });
  } catch (error: any) {
    console.error("[Retention Evaluator Cron Error]:", error?.message || "Internal error");
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Internal server error during retention evaluation",
      },
      { status: 500 }
    );
  }
}
