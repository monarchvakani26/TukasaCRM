import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { WhatsAppScheduledJob } from "@/lib/db/models/WhatsAppScheduledJob";
import { Customer } from "@/lib/db/models/Customer";
import { Appointment } from "@/lib/db/models/Appointment";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { processDueWhatsAppJobs } from "@/lib/whatsapp/scheduler";
import { z } from "zod";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));
    const status = searchParams.get("status")?.trim();
    const jobType = searchParams.get("jobType")?.trim();

    const query: any = {};
    if (status && status !== "ALL") query.status = status;
    if (jobType && jobType !== "ALL") query.jobType = jobType;

    const skip = (page - 1) * limit;

    const [jobs, totalCount, statusCounts] = await Promise.all([
      WhatsAppScheduledJob.find(query)
        .populate("customerId", "name phone")
        .populate("appointmentId", "bookingReference date startTime")
        .sort({ scheduledFor: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      WhatsAppScheduledJob.countDocuments(query),
      WhatsAppScheduledJob.aggregate([
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const counts = {
      PENDING: 0,
      PROCESSING: 0,
      COMPLETED: 0,
      FAILED: 0,
      CANCELLED: 0,
    };
    for (const sc of statusCounts) {
      if (sc._id in counts) {
        counts[sc._id as keyof typeof counts] = sc.count;
      }
    }

    const formatted = jobs.map((j) => {
      const customer = j.customerId as any;
      const appointment = j.appointmentId as any;
      return {
        id: j._id.toString(),
        jobType: j.jobType,
        recipientPhone: j.recipientPhone,
        customerName: customer?.name || "Client",
        appointmentReference: appointment?.bookingReference || null,
        scheduledFor: j.scheduledFor ? new Date(j.scheduledFor).toISOString() : null,
        status: j.status,
        attempts: j.attempts,
        maxAttempts: j.maxAttempts,
        lastError: j.lastError,
        executedAt: j.executedAt ? new Date(j.executedAt).toISOString() : null,
        createdAt: new Date(j.createdAt).toISOString(),
      };
    });

    return apiSuccess({
      jobs: formatted,
      counts,
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit) || 1,
      },
    });
  } catch (error: any) {
    console.error("Error fetching WhatsApp jobs:", error);
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to fetch jobs", "SERVER_ERROR", 500);
  }
}

const TriggerSchema = z.object({
  forceJobId: z.string().optional(),
  batchSize: z.number().min(1).max(50).optional().default(10),
});

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    const body = await req.json().catch(() => ({}));
    const parsed = TriggerSchema.safeParse(body);

    const forceJobId = parsed.success ? parsed.data.forceJobId : undefined;
    const batchSize = parsed.success ? parsed.data.batchSize : 10;

    const workerId = `manual_${user.role.toLowerCase()}_${Date.now()}`;
    const result = await processDueWhatsAppJobs({
      workerId,
      batchSize,
      forceJobId,
    });

    return apiSuccess({
      message: `Queue processed: ${result.succeeded} succeeded, ${result.failed} failed, ${result.skipped} skipped`,
      result,
    });
  } catch (error: any) {
    console.error("Error manually processing WhatsApp queue:", error);
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to trigger queue processing", "SERVER_ERROR", 500);
  }
}

