import { NextRequest, NextResponse } from "next/server";
import { processDueWhatsAppJobs } from "@/lib/whatsapp/scheduler";

export const dynamic = "force-dynamic";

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

    // Enforce secret in production if configured
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json(
        { success: false, error: "Unauthorized cron execution" },
        { status: 401 }
      );
    }

    const workerId = `cron_${Date.now()}`;
    const result = await processDueWhatsAppJobs({ workerId, batchSize: 20 });

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      workerId,
      result,
    });
  } catch (error: any) {
    console.error("Cron WhatsApp worker error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to execute cron worker" },
      { status: 500 }
    );
  }
}

