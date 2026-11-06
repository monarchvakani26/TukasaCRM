import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { Customer } from "@/lib/db/models/Customer";
import { Appointment, generateSlotLockTokens } from "@/lib/db/models/Appointment";
import { CreateBookingRequestSchema } from "@/types/api";
import { siteConfig } from "@/config/site";
import {
  normalizePhone,
  generateBookingReference,
} from "@/lib/utils";
import {
  apiSuccess,
  apiError,
  getCorsHeaders,
  handleOptions,
  checkRateLimitAsync,
} from "@/lib/api-response";
import { sendWhatsAppTemplateMessage } from "@/lib/whatsapp/client";
import {
  scheduleAppointmentReminder,
  formatKolkataDateTime,
} from "@/lib/whatsapp/scheduler";

export async function OPTIONS(req: NextRequest) {
  return handleOptions(req);
}

function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
}

export async function POST(req: NextRequest) {
  const corsHeaders = getCorsHeaders(req);

  // Rate limit: 20 bookings per 15 minutes per IP (Shared distributed MongoDB Token Bucket)
  const rl = await checkRateLimitAsync(req, 20, 15 * 60 * 1000);
  const responseHeaders = { ...corsHeaders, ...rl.headers };

  if (!rl.isAllowed) {
    return apiError(
      "Booking request limit reached. Please wait a few minutes before trying again.",
      "RATE_LIMIT_EXCEEDED",
      429,
      undefined,
      responseHeaders
    );
  }

  try {
    const rawBody = await req.json().catch(() => null);
    if (!rawBody) {
      return apiError(
        "Invalid JSON request body",
        "BAD_REQUEST",
        400,
        undefined,
        responseHeaders
      );
    }

    // 1. Zod schema validation
    const parsed = CreateBookingRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        "Validation failed for booking payload",
        "VALIDATION_ERROR",
        422,
        parsed.error.format(),
        responseHeaders
      );
    }

    const {
      serviceId,
      date,
      startTime,
      customerName,
      customerPhone,
      customerEmail,
      staffId,
      notes,
    } = parsed.data;

    // Validate date is not in the past
    const requestedDate = new Date(`${date}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (requestedDate < today) {
      return apiError(
        "Cannot book appointments for past dates",
        "INVALID_DATE",
        400,
        undefined,
        responseHeaders
      );
    }

    await connectToDatabase();

    // 2. Validate Service
    const service = await Service.findOne({ _id: serviceId, isActive: true });
    if (!service) {
      return apiError(
        "Selected service does not exist or is inactive",
        "SERVICE_NOT_FOUND",
        404,
        undefined,
        responseHeaders
      );
    }

    const totalDuration =
      service.durationMinutes + (service.bufferTimeMinutes || 0);
    const startMin = timeToMinutes(startTime);
    const endMin = startMin + service.durationMinutes;
    const endTime = minutesToTime(endMin);

    // Compute exact ISO UTC timestamps for conflict checking
    const startAt = new Date(`${date}T${startTime}:00Z`);
    const endAt = new Date(`${date}T${endTime}:00Z`);

    // 3. Resolve Staff Assignment
    let assignedStaffId = staffId;
    let assignedStaffName = "Salon Specialist";

    if (staffId) {
      const staffMember = await Staff.findOne({ _id: staffId, isActive: true });
      if (!staffMember) {
        return apiError(
          "Selected staff member was not found",
          "STAFF_NOT_FOUND",
          404,
          undefined,
          responseHeaders
        );
      }
      assignedStaffName = staffMember.name;
    } else {
      // Find an available active staff member who is free during this slot
      const dayOfWeek = requestedDate.getDay();
      const allStaff = await Staff.find({ isActive: true });
      const eligibleStaff = allStaff.filter((s) => {
        const schedule = s.workingHours.find((h) => h.day === dayOfWeek);
        return schedule && schedule.isAvailable;
      });

      // Find which eligible staff member has no overlapping booking
      for (const staff of eligibleStaff) {
        const conflict = await Appointment.findOne({
          staffId: staff._id,
          date,
          status: { $in: ["PENDING", "CONFIRMED", "IN_SERVICE"] },
          $or: [
            {
              startAt: { $lt: endAt },
              endAt: { $gt: startAt },
            },
          ],
        });

        if (!conflict) {
          assignedStaffId = staff._id.toString();
          assignedStaffName = staff.name;
          break;
        }
      }
    }

    // 4. Concurrency & Overlap Conflict Protection
    // Concurrency safety check: Ensure no overlapping appointment exists for assigned staff
    const conflictQuery: any = {
      date,
      status: { $in: ["PENDING", "CONFIRMED", "IN_SERVICE"] },
      $or: [
        {
          startAt: { $lt: endAt },
          endAt: { $gt: startAt },
        },
      ],
    };

    if (assignedStaffId) {
      conflictQuery.staffId = assignedStaffId;
    }

    const existingConflict = await Appointment.findOne(conflictQuery);

    if (existingConflict) {
      return apiError(
        "The requested time slot has just been reserved by another client. Please select another slot.",
        "SLOT_ALREADY_BOOKED",
        409,
        {
          conflictingDate: date,
          conflictingStartTime: startTime,
        },
        responseHeaders
      );
    }

    // 5. Customer Record Resolution (Find or Create)
    const normalizedPhone = normalizePhone(customerPhone);
    let customer = await Customer.findOne({ phone: normalizedPhone });

    if (!customer) {
      customer = await Customer.create({
        name: customerName.trim(),
        phone: normalizedPhone,
        email: customerEmail?.trim() || undefined,
        tags: ["Online Booking"],
        totalVisits: 0,
        totalSpend: 0,
      });
    } else {
      // Update email if provided
      if (customerEmail && !customer.email) {
        customer.email = customerEmail.trim();
        await customer.save();
      }
    }

    // 6. Generate Unique Collision-Resistant Public Reference
    let bookingReference = generateBookingReference();
    let isUnique = false;
    let attempts = 0;

    while (!isUnique && attempts < 5) {
      const exists = await Appointment.findOne({ bookingReference });
      if (!exists) {
        isUnique = true;
      } else {
        bookingReference = generateBookingReference();
        attempts++;
      }
    }

    // 7. Atomic Creation with Discrete Slot Locks
    const slotLocks = assignedStaffId
      ? generateSlotLockTokens(date, assignedStaffId, startTime, endTime)
      : [];

    const newAppointment = await Appointment.create({
      bookingReference,
      customerId: customer._id,
      serviceId: service._id,
      staffId: assignedStaffId || undefined,
      date,
      startTime,
      endTime,
      startAt,
      endAt,
      slotLocks,
      status: "CONFIRMED",
      source: "ONLINE_BOOKING",
      price: service.price,
      notes: notes?.trim() || undefined,
    });

    // 8. Non-blocking WhatsApp booking confirmation & 24h reminder scheduling
    const { dateStr, timeStr } = formatKolkataDateTime(newAppointment.startAt);
    sendWhatsAppTemplateMessage({
      recipientPhone: customer.phone,
      templateName: "appointment_confirmation",
      customerId: customer._id.toString(),
      appointmentId: newAppointment._id.toString(),
      idempotencyKey: `confirm_${newAppointment.bookingReference}`,
      parameters: {
        customerName: customer.name || "Customer",
        serviceName: service.name,
        date: dateStr,
        time: timeStr,
        staffName: assignedStaffName,
        bookingReference: newAppointment.bookingReference,
      },
    })
      .then((res) => {
        if (res.success) {
          Appointment.updateOne(
            { _id: newAppointment._id },
            { $set: { confirmationSentAt: new Date() } }
          ).catch((e) => console.error("Error updating confirmationSentAt:", e));
        }
      })
      .catch((err) => console.error("Non-blocking confirmation error:", err));

    scheduleAppointmentReminder(newAppointment._id).catch((err) =>
      console.error("Non-blocking reminder schedule error:", err)
    );

    // 9. Safe Public Response (No PII Leakage)
    // Only return safe reference, service summary, and masked/clean confirmation
    const confirmationData = {
      bookingReference: newAppointment.bookingReference,
      status: newAppointment.status,
      service: {
        id: service._id.toString(),
        name: service.name,
        durationMinutes: service.durationMinutes,
        price: service.price,
      },
      staffName: assignedStaffName,
      date: newAppointment.date,
      startTime: newAppointment.startTime,
      endTime: newAppointment.endTime,
      salonLocation: siteConfig.contact.address,
      contactPhone: siteConfig.contact.phone,
      instructions:
        "Please arrive 10 minutes prior to your scheduled time at Tukasa Salon.",
    };

    return apiSuccess(
      confirmationData,
      201,
      responseHeaders
    );
  } catch (error: any) {
    console.error("Error creating public appointment:", error);

    // Check for MongoDB unique constraint violation (slotLocks or bookingReference)
    if (error.code === 11000) {
      const isSlotConflict = error.message?.includes("slotLocks");
      return apiError(
        isSlotConflict
          ? "The requested time slot has just been reserved by another client. Please pick another available slot."
          : "A booking collision occurred. Please retry with your selected slot.",
        "SLOT_ALREADY_BOOKED",
        409,
        undefined,
        responseHeaders
      );
    }

    return apiError(
      "Failed to process appointment booking",
      "SERVER_ERROR",
      500,
      undefined,
      responseHeaders
    );
  }
}

