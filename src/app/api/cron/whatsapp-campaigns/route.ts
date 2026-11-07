import { NextRequest, NextResponse } from "next/server";
import { processDueCampaignRecipients } from "@/lib/campaigns/campaign-worker";
import { evaluateRetentionAutomations } from "@/lib/retention/retention-evaluator";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/whatsapp-campaigns
 * POST /api/cron/whatsapp-campaigns
 *
 * Automated cron trigger for promotional WhatsApp campaigns.
 * Authentication: Authorization: Bearer <CRON_SECRET> OR ?token=<CRON_SECRET>
 */
export async function GET(req: NextRequest) {
  return handleCampaignCronExecution(req);
}

export async function POST(req: NextRequest) {
  return handleCampaignCronExecution(req);
}

async function handleCampaignCronExecution(req: NextRequest) {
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

    // 3. Optional Retention Automation Evaluation
    let retentionSummary = null;
    if (req.nextUrl.searchParams.get("evaluateRetention") === "true") {
      retentionSummary = await evaluateRetentionAutomations({ evalDate: new Date() });
    }

    // 4. Bounded Execution Limits
    const batchSize = Math.min(
      50,
      Math.max(1, parseInt(req.nextUrl.searchParams.get("batch") || "20", 10))
    );
    const workerId = `cron_mktg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const result = await processDueCampaignRecipients({
      workerId,
      batchSize,
    });

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      retention: retentionSummary,
      ...result,
    });
  } catch (error: any) {
    console.error("[Campaign Cron Error]:", error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Internal server error during campaign cron execution",
      },
      { status: 500 }
    );
  }
}

