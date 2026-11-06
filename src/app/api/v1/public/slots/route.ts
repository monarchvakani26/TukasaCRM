import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { Appointment } from "@/lib/db/models/Appointment";
import { GetSlotsQuerySchema } from "@/types/api";
import {
  apiSuccess,
  apiError,
  getCorsHeaders,
  handleOptions,
  checkRateLimitAsync,
} from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function OPTIONS(req: NextRequest) {
  return handleOptions(req);
}

// Convert "HH:MM" to total minutes from midnight
function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

// Convert total minutes from midnight to "HH:MM"
function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
}

export async function GET(req: NextRequest) {
  const corsHeaders = getCorsHeaders(req);
  const rl = await checkRateLimitAsync(req, 60, 60 * 1000);
  const responseHeaders = { ...corsHeaders, ...rl.headers };

  if (!rl.isAllowed) {
    return apiError(
      "Too many requests. Please try again later.",
      "RATE_LIMIT_EXCEEDED",
      429,
      undefined,
      responseHeaders
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const parsedQuery = GetSlotsQuerySchema.safeParse({
      serviceId: searchParams.get("serviceId"),
      date: searchParams.get("date"),
      staffId: searchParams.get("staffId") || undefined,
    });

    if (!parsedQuery.success) {
      return apiError(
        "Invalid query parameters",
        "VALIDATION_ERROR",
        400,
        parsedQuery.error.format(),
        responseHeaders
      );
    }

    const { serviceId, date, staffId } = parsedQuery.data;

    // Validate that the requested date is not in the past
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

    // 1. Fetch Service
    const service = await Service.findOne({ _id: serviceId, isActive: true });
    if (!service) {
      return apiError(
        "Service not found or is currently inactive",
        "NOT_FOUND",
        404,
        undefined,
        responseHeaders
      );
    }

    const totalDurationMinutes =
      service.durationMinutes + (service.bufferTimeMinutes || 0);
    const dayOfWeek = requestedDate.getDay(); // 0 = Sun, 1 = Mon ...

    // 2. Fetch Eligible Staff
    const staffQuery: any = { isActive: true };
    if (staffId) {
      staffQuery._id = staffId;
    }

    const allStaff = await Staff.find(staffQuery);

    // Filter staff working on this day
    const availableStaffToday = allStaff.filter((staff) => {
      const schedule = staff.workingHours.find((h) => h.day === dayOfWeek);
      return schedule && schedule.isAvailable;
    });

    // If salon has no staff configured yet, provide standard operating slots (10:00 to 19:00)
    const salonOpenTime = "10:00";
    const salonCloseTime = "19:00";
    const openMinutes = timeToMinutes(salonOpenTime);
    const closeMinutes = timeToMinutes(salonCloseTime);

    // 3. Fetch existing appointments for the date
    const appointmentFilter: any = {
      date,
      status: { $in: ["PENDING", "CONFIRMED", "IN_SERVICE"] },
    };
    if (staffId) {
      appointmentFilter.staffId = staffId;
    }

    const existingAppointments = await Appointment.find(appointmentFilter)
      .select("staffId startTime endTime")
      .lean();

    // 4. Generate candidate 30-minute intervals
    const availableSlots: string[] = [];
    const intervalStep = 30; // 30 mins interval

    for (
      let currentMin = openMinutes;
      currentMin + service.durationMinutes <= closeMinutes;
      currentMin += intervalStep
    ) {
      const slotStartTime = minutesToTime(currentMin);
      const slotEndTime = minutesToTime(currentMin + totalDurationMinutes);
      const slotStartMinutes = currentMin;
      const slotEndMinutes = currentMin + totalDurationMinutes;

      let isSlotFree = false;

      if (availableStaffToday.length > 0) {
        // Find if at least one staff member is free during this entire window
        const freeStaff = availableStaffToday.some((staff) => {
          const shift = staff.workingHours.find((h) => h.day === dayOfWeek);
          if (!shift) return false;

          const staffShiftStart = timeToMinutes(shift.startTime);
          const staffShiftEnd = timeToMinutes(shift.endTime);

          if (
            slotStartMinutes < staffShiftStart ||
            slotEndMinutes > staffShiftEnd
          ) {
            return false;
          }

          // Check if this staff has any overlapping appointment
          const hasConflict = existingAppointments.some((apt) => {
            if (apt.staffId && apt.staffId.toString() !== staff._id.toString()) {
              return false;
            }
            const aptStart = timeToMinutes(apt.startTime);
            const aptEnd = timeToMinutes(apt.endTime);
            // Overlap check
            return slotStartMinutes < aptEnd && slotEndMinutes > aptStart;
          });

          return !hasConflict;
        });

        isSlotFree = freeStaff;
      } else {
        // Fallback when staff records aren't seeded yet: check appointment conflicts directly
        const hasConflict = existingAppointments.some((apt) => {
          const aptStart = timeToMinutes(apt.startTime);
          const aptEnd = timeToMinutes(apt.endTime);
          return slotStartMinutes < aptEnd && slotEndMinutes > aptStart;
        });
        isSlotFree = !hasConflict;
      }

      if (isSlotFree) {
        availableSlots.push(slotStartTime);
      }
    }

    return apiSuccess(
      {
        date,
        serviceId: service._id.toString(),
        serviceName: service.name,
        durationMinutes: service.durationMinutes,
        availableSlots,
        totalAvailable: availableSlots.length,
      },
      200,
      responseHeaders
    );
  } catch (error: any) {
    console.error("Error calculating slots:", error);
    return apiError(
      "Failed to calculate appointment slots",
      "SERVER_ERROR",
      500,
      undefined,
      responseHeaders
    );
  }
}

