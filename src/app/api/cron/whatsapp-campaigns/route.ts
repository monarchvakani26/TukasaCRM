import { NextRequest, NextResponse } from "next/server";
import { verifyCronBearerAuth, parseStrictCronBatchSize } from "@/lib/auth/cron-auth";
import { processDueCampaignRecipients } from "@/lib/campaigns/campaign-worker";
import { evaluateRetentionAutomations } from "@/lib/retention/retention-evaluator";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/whatsapp-campaigns
 * POST /api/cron/whatsapp-campaigns
 *
 * Automated cron trigger for promotional WhatsApp campaigns.
 * Authentication: Authorization: Bearer <CRON_SECRET> only.
 */
export async function GET(req: NextRequest) {
  return handleCampaignCronExecution(req);
}

export async function POST(req: NextRequest) {
  return handleCampaignCronExecution(req);
}

async function handleCampaignCronExecution(req: NextRequest) {
  try {
    const authError = verifyCronBearerAuth(req);
    if (authError) return authError;

    const batchCheck = parseStrictCronBatchSize(req, 20, 50);
    if (!batchCheck.ok) return batchCheck.response;
    const { batchSize } = batchCheck;

    let retentionSummary = null;
    if (req.nextUrl.searchParams.get("evaluateRetention") === "true") {
      retentionSummary = await evaluateRetentionAutomations({ evalDate: new Date() });
    }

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
    console.error("[Campaign Cron Error]:", error?.message || "Internal error");
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Internal server error during campaign cron execution",
      },
      { status: 500 }
    );
  }
}
