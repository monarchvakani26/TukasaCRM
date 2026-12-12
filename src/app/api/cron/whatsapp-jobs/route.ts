import { NextRequest, NextResponse } from "next/server";
import { verifyCronBearerAuth, parseStrictCronBatchSize } from "@/lib/auth/cron-auth";
import { processDueWhatsAppJobs } from "@/lib/whatsapp/scheduler";

export const dynamic = "force-dynamic";

/**
 * Automated cron trigger for scheduled transactional WhatsApp jobs.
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

    const batchCheck = parseStrictCronBatchSize(req, 20, 50);
    if (!batchCheck.ok) return batchCheck.response;
    const { batchSize } = batchCheck;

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
    console.error("Cron WhatsApp worker execution error:", error?.message || "Internal error");
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Failed to execute cron worker",
      },
      { status: 500 }
    );
  }
}
