import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { WhatsAppScheduledJob } from "@/lib/db/models/WhatsAppScheduledJob";
import { Appointment } from "@/lib/db/models/Appointment";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { Invoice } from "@/lib/db/models/Invoice";
import { sendWhatsAppTemplateMessage } from "./client";
import { siteConfig } from "@/config/site";
import { resolveAppointmentSummary } from "@/lib/appointments/helpers";

/**
 * Formats a Date object in Indian Standard Time (Asia/Kolkata)
 */
export function formatKolkataDateTime(date: Date): { dateStr: string; timeStr: string } {
  const d = new Date(date);
  const dateStr = d.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const timeStr = d.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  return { dateStr, timeStr };
}

/**
 * Computes the optimal reminder dispatch time in Asia/Kolkata context.
 * Standard rule: 24 hours prior to appointment start.
 * Same-day / Short notice rules:
 * - If booked > 24 hours in advance: exactly 24 hours prior.
 * - If booked between 2 and 24 hours in advance: 2 hours prior to start.
 * - If booked between 30 min and 2 hours in advance: 5 minutes from now.
 * - If booked < 30 minutes in advance or already passed: null (suppress reminder).
 */
export function computeReminderTime(
  appointmentStartAt: Date,
  referenceNow: Date = new Date()
): Date | null {
  const startMs = new Date(appointmentStartAt).getTime();
  const nowMs = referenceNow.getTime();
  const diffMs = startMs - nowMs;

  // If appointment is in the past or starts in less than 30 minutes, suppress reminder
  if (diffMs <= 30 * 60 * 1000) {
    return null;
  }

  const twentyFourHoursPrior = new Date(startMs - 24 * 60 * 60 * 1000);
  if (twentyFourHoursPrior.getTime() > nowMs) {
    return twentyFourHoursPrior;
  }

  // Same-day booking: if at least 2 hours remain, remind 2 hours prior
  if (diffMs > 2 * 60 * 60 * 1000) {
    return new Date(startMs - 2 * 60 * 60 * 1000);
  }

  // Between 30 minutes and 2 hours away: remind shortly (in 2 minutes)
  return new Date(nowMs + 2 * 60 * 1000);
}

/**
 * Schedules a persistent 24-hour reminder job for an appointment.
 */
export async function scheduleAppointmentReminder(
  appointmentId: string | mongoose.Types.ObjectId
): Promise<any | null> {
  try {
    await connectToDatabase();
    const appointment = await Appointment.findById(appointmentId);
    if (!appointment) return null;

    if (["CANCELLED", "NO_SHOW", "COMPLETED"].includes(appointment.status)) {
      return null;
    }

    const scheduledFor = computeReminderTime(appointment.startAt);
    if (!scheduledFor) {
      return null; // Suppressed for immediate/past appointments
    }

    const customer = await Customer.findById(appointment.customerId);
    if (!customer || !customer.phone) return null;

    // Invalidate any previously pending reminder job for this appointment
    await cancelAppointmentReminders(appointment._id);

    const idempotencyKey = `reminder_${appointment._id.toString()}_${appointment.startAt.getTime()}`;

    const job = await WhatsAppScheduledJob.create({
      jobType: "APPOINTMENT_REMINDER",
      appointmentId: appointment._id,
      customerId: customer._id,
      recipientPhone: customer.phone,
      scheduledFor,
      status: "PENDING",
      idempotencyKey,
      metadata: {
        bookingReference: appointment.bookingReference,
        appointmentDate: appointment.date,
        appointmentTime: appointment.startTime,
      },
    });

    return job;
  } catch (error: any) {
    console.error("Failed to schedule appointment reminder:", error);
    return null;
  }
}

/**
 * Cancels all pending reminder jobs for a given appointment.
 */
export async function cancelAppointmentReminders(
  appointmentId: string | mongoose.Types.ObjectId
): Promise<number> {
  try {
    await connectToDatabase();
    const result = await WhatsAppScheduledJob.updateMany(
      {
        appointmentId,
        jobType: "APPOINTMENT_REMINDER",
        status: { $in: ["PENDING", "PROCESSING"] },
      },
      {
        $set: {
          status: "CANCELLED",
          lastError: "Cancelled by appointment update/cancellation event",
        },
      }
    );
    return result.modifiedCount;
  } catch (error) {
    console.error("Error cancelling appointment reminders:", error);
    return 0;
  }
}

/**
 * Reschedules reminder for an updated appointment slot.
 */
export async function rescheduleAppointmentReminder(
  appointmentId: string | mongoose.Types.ObjectId
): Promise<any | null> {
  await cancelAppointmentReminders(appointmentId);
  return scheduleAppointmentReminder(appointmentId);
}

/**
 * Schedules a post-service follow-up job for a completed appointment.
 */
export async function scheduleServiceFollowup(
  appointmentId: string | mongoose.Types.ObjectId,
  delayHours = 2
): Promise<any | null> {
  try {
    await connectToDatabase();
    const appointment = await Appointment.findById(appointmentId);
    if (!appointment || appointment.status !== "COMPLETED") return null;

    const customer = await Customer.findById(appointment.customerId);
    if (!customer || !customer.phone) return null;

    const scheduledFor = new Date(Date.now() + delayHours * 60 * 60 * 1000);
    const idempotencyKey = `followup_${appointment._id.toString()}_${appointment.updatedAt.getTime()}`;

    const job = await WhatsAppScheduledJob.create({
      jobType: "SERVICE_FOLLOWUP",
      appointmentId: appointment._id,
      customerId: customer._id,
      recipientPhone: customer.phone,
      scheduledFor,
      status: "PENDING",
      idempotencyKey,
      metadata: {
        bookingReference: appointment.bookingReference,
      },
    });

    return job;
  } catch (error: any) {
    console.error("Failed to schedule service followup:", error);
    return null;
  }
}

export interface ProcessJobsResult {
  processed: number;
  succeeded: number;
  failed: number;
  skipped: number;
  details: Array<{
    jobId: string;
    jobType: string;
    status: string;
    error?: string;
  }>;
}

/**
 * Worker engine: Atomically locks and executes due scheduled WhatsApp jobs.
 * Prevents concurrent dispatch collisions across multi-process PM2 / cluster instances.
 */
export async function processDueWhatsAppJobs(options?: {
  workerId?: string;
  batchSize?: number;
  forceJobId?: string;
}): Promise<ProcessJobsResult> {
  await connectToDatabase();

  const workerId = options?.workerId || `worker_${process.pid}_${Date.now()}`;
  const batchSize = options?.batchSize || 10;
  const now = new Date();

  // 1. Release stale locks older than 5 minutes
  const fiveMinutesAgo = new Date(now.getTime() - 5 * 60 * 1000);
  await WhatsAppScheduledJob.updateMany(
    {
      status: "PROCESSING",
      lockedAt: { $lt: fiveMinutesAgo },
    },
    {
      $set: {
        status: "PENDING",
        lockedAt: undefined,
        lockedBy: undefined,
        lastError: "Lock timed out; released for re-processing",
      },
    }
  );

  // 2. Fetch candidate due jobs
  const query: any = {
    status: "PENDING",
    scheduledFor: { $lte: now },
  };

  if (options?.forceJobId) {
    query._id = options.forceJobId;
    delete query.scheduledFor; // Allow manual immediate execution
  }

  const candidateJobs = await WhatsAppScheduledJob.find(query)
    .sort({ scheduledFor: 1 })
    .limit(batchSize)
    .lean();

  const summary: ProcessJobsResult = {
    processed: 0,
    succeeded: 0,
    failed: 0,
    skipped: 0,
    details: [],
  };

  for (const candidate of candidateJobs) {
    // 3. Concurrency-Safe Atomic Lock Reservation
    const lockedJob = await WhatsAppScheduledJob.findOneAndUpdate(
      {
        _id: candidate._id,
        status: "PENDING",
      },
      {
        $set: {
          status: "PROCESSING",
          lockedAt: new Date(),
          lockedBy: workerId,
        },
        $inc: { attempts: 1 },
      },
      { new: true }
    );

    // Another worker grabbed it first
    if (!lockedJob) {
      summary.skipped++;
      continue;
    }

    summary.processed++;

    try {
      if (lockedJob.jobType === "APPOINTMENT_REMINDER") {
        const appointment = await Appointment.findById(lockedJob.appointmentId);
        // Suppress reminder if appointment cancelled, no-show, in-service, completed, or already started
        const isPastStart = appointment ? new Date(appointment.startAt).getTime() <= Date.now() : false;
        if (
          !appointment ||
          ["CANCELLED", "NO_SHOW", "IN_SERVICE", "COMPLETED"].includes(appointment.status) ||
          isPastStart
        ) {
          lockedJob.status = "CANCELLED";
          lockedJob.lastError = !appointment
            ? "Appointment was not found"
            : ["CANCELLED", "NO_SHOW"].includes(appointment.status)
            ? `Appointment is in ${appointment.status} status; reminder cancelled`
            : isPastStart
            ? "Appointment start time has already passed; reminder suppressed"
            : `Appointment is already in ${appointment.status} status; reminder suppressed`;
          await lockedJob.save();
          summary.details.push({
            jobId: lockedJob._id.toString(),
            jobType: lockedJob.jobType,
            status: "CANCELLED",
          });
          continue;
        }

        const customer = await Customer.findById(lockedJob.customerId);
        const service = await Service.findById(appointment.serviceId);
        const aptSummary = resolveAppointmentSummary({
          ...appointment.toObject(),
          serviceId: service || appointment.serviceId,
        });

        const { dateStr, timeStr } = formatKolkataDateTime(appointment.startAt);

        const sendResult = await sendWhatsAppTemplateMessage({
          recipientPhone: lockedJob.recipientPhone,
          templateName: "appointment_reminder",
          customerId: lockedJob.customerId.toString(),
          appointmentId: appointment._id.toString(),
          idempotencyKey: `exec_${lockedJob.idempotencyKey || lockedJob._id.toString()}`,
          parameters: {
            customerName: customer?.name || "Valued Client",
            serviceName: aptSummary.serviceName || "Salon Service",
            date: dateStr,
            time: timeStr,
            salonAddress: siteConfig.contact.address,
          },
        });

        if (sendResult.success) {
          lockedJob.status = "COMPLETED";
          lockedJob.executedAt = new Date();
          await lockedJob.save();

          await Appointment.updateOne(
            { _id: appointment._id },
            { $set: { reminderSentAt: new Date() } }
          );

          summary.succeeded++;
          summary.details.push({
            jobId: lockedJob._id.toString(),
            jobType: lockedJob.jobType,
            status: "COMPLETED",
          });
        } else {
          throw new Error(sendResult.error || "Failed to dispatch reminder via Meta");
        }
      } else if (lockedJob.jobType === "SERVICE_FOLLOWUP") {
        const appointment = await Appointment.findById(lockedJob.appointmentId);
        if (!appointment || appointment.status !== "COMPLETED") {
          lockedJob.status = "CANCELLED";
          lockedJob.lastError = "Appointment is not completed";
          await lockedJob.save();
          summary.details.push({
            jobId: lockedJob._id.toString(),
            jobType: lockedJob.jobType,
            status: "CANCELLED",
          });
          continue;
        }

        const customer = await Customer.findById(lockedJob.customerId);
        const service = await Service.findById(appointment.serviceId);
        const aptSummary = resolveAppointmentSummary({
          ...appointment.toObject(),
          serviceId: service || appointment.serviceId,
        });

        const sendResult = await sendWhatsAppTemplateMessage({
          recipientPhone: lockedJob.recipientPhone,
          templateName: "service_followup",
          customerId: lockedJob.customerId.toString(),
          appointmentId: appointment._id.toString(),
          idempotencyKey: `exec_${lockedJob.idempotencyKey || lockedJob._id.toString()}`,
          parameters: {
            customerName: customer?.name || "Valued Client",
            serviceName: aptSummary.serviceName || "Hair & Beauty Service",
          },
        });

        if (sendResult.success) {
          lockedJob.status = "COMPLETED";
          lockedJob.executedAt = new Date();
          await lockedJob.save();

          await Appointment.updateOne(
            { _id: appointment._id },
            { $set: { followupSentAt: new Date() } }
          );

          summary.succeeded++;
          summary.details.push({
            jobId: lockedJob._id.toString(),
            jobType: lockedJob.jobType,
            status: "COMPLETED",
          });
        } else {
          throw new Error(sendResult.error || "Failed to dispatch followup");
        }
      } else if (lockedJob.jobType === "INVOICE_RECEIPT") {
        const invoice = await Invoice.findById(lockedJob.invoiceId);
        if (!invoice) {
          lockedJob.status = "CANCELLED";
          lockedJob.lastError = "Invoice not found";
          await lockedJob.save();
          summary.details.push({
            jobId: lockedJob._id.toString(),
            jobType: lockedJob.jobType,
            status: "CANCELLED",
          });
          continue;
        }

        const customer = await Customer.findById(lockedJob.customerId);
        const sendResult = await sendWhatsAppTemplateMessage({
          recipientPhone: lockedJob.recipientPhone,
          templateName: "invoice_receipt",
          customerId: lockedJob.customerId.toString(),
          invoiceId: invoice._id.toString(),
          idempotencyKey: `exec_${lockedJob.idempotencyKey || lockedJob._id.toString()}`,
          parameters: {
            customerName: customer?.name || "Customer",
            invoiceNumber: invoice.invoiceNumber,
            totalAmount: invoice.total,
            paymentMode: invoice.paymentMethod || "UPI",
            balanceAmount: invoice.balanceAmount,
          },
        });

        if (sendResult.success) {
          lockedJob.status = "COMPLETED";
          lockedJob.executedAt = new Date();
          await lockedJob.save();

          await Invoice.updateOne(
            { _id: invoice._id },
            { $set: { receiptSentAt: new Date() } }
          );

          summary.succeeded++;
          summary.details.push({
            jobId: lockedJob._id.toString(),
            jobType: lockedJob.jobType,
            status: "COMPLETED",
          });
        } else {
          throw new Error(sendResult.error || "Failed to dispatch receipt");
        }
      }
    } catch (err: any) {
      console.error(`Error processing scheduled job ${lockedJob._id}:`, err);
      summary.failed++;

      if (lockedJob.attempts >= lockedJob.maxAttempts) {
        lockedJob.status = "FAILED";
        lockedJob.lastError = err.message || "Exceeded maximum retry attempts";
      } else {
        // Linear retry backoff: retry in 5 minutes
        lockedJob.status = "PENDING";
        lockedJob.scheduledFor = new Date(Date.now() + 5 * 60 * 1000);
        lockedJob.lastError = err.message || "Temporary execution failure";
      }

      await lockedJob.save();

      summary.details.push({
        jobId: lockedJob._id.toString(),
        jobType: lockedJob.jobType,
        status: lockedJob.status,
        error: err.message,
      });
    }
  }

  return summary;
}

