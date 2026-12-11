import mongoose from "mongoose";
import { Service, type IServiceDocument } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { Appointment, generateSlotLockTokens } from "@/lib/db/models/Appointment";
import { siteConfig } from "@/config/site";
import {
  addDaysToDateStr,
  getKolkataNow,
  getKolkataWeekday,
  getMinutesOnKolkataDate,
  isValidDateStr,
  minutesToTime,
  parseKolkataDateTime,
  timeToMinutes,
} from "./kolkata-time";

export class BookingHttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown
  ) {
    super(message);
  }
}

export interface ResolvedCatalogSelection {
  services: IServiceDocument[];
  addOns: IServiceDocument[];
  serviceDurationMinutes: number;
  bufferTimeMinutes: number;
  totalAmount: number;
  totalFrom: boolean;
}

async function findServicesByTokens(
  tokens: string[],
  kind: "SERVICE" | "ADDON"
): Promise<Map<string, IServiceDocument>> {
  const objectIds = tokens.filter((t) => mongoose.Types.ObjectId.isValid(t));
  const slugs = tokens.map((t) => t.trim().toLowerCase());

  const queryFilter: any = {
    isActive: true,
    $or: [
      ...(objectIds.length > 0 ? [{ _id: { $in: objectIds } }] : []),
      ...(slugs.length > 0 ? [{ slug: { $in: slugs } }] : []),
    ],
  };

  if (kind === "ADDON") {
    queryFilter.itemKind = "ADDON";
  } else {
    queryFilter.itemKind = { $ne: "ADDON" };
  }

  const docs = queryFilter.$or.length > 0 ? await Service.find(queryFilter) : [];
  const lookup = new Map<string, IServiceDocument>();
  for (const doc of docs) {
    lookup.set(doc._id.toString(), doc);
    if (doc.slug) lookup.set(doc.slug.toLowerCase(), doc);
  }
  return lookup;
}

/**
 * Resolves single or multiple service identifiers (MongoDB ObjectId or website slug)
 * plus optional add-on identifiers from the authoritative CRM catalogue.
 */
export async function resolveCatalogSelection(input: {
  serviceId?: string;
  serviceIds?: string[];
  addOnIds?: string[];
}): Promise<ResolvedCatalogSelection> {
  const rawServiceTokens =
    input.serviceIds && input.serviceIds.length > 0
      ? input.serviceIds
      : input.serviceId
        ? [input.serviceId]
        : [];

  const serviceTokens = Array.from(
    new Set(rawServiceTokens.map((s) => s.trim()).filter(Boolean))
  );

  if (serviceTokens.length === 0) {
    throw new BookingHttpError(
      400,
      "VALIDATION_ERROR",
      "At least one serviceId or serviceIds entry is required"
    );
  }

  const addOnTokens = Array.from(
    new Set((input.addOnIds || []).map((a) => a.trim()).filter(Boolean))
  );

  const [serviceLookup, addOnLookup] = await Promise.all([
    findServicesByTokens(serviceTokens, "SERVICE"),
    addOnTokens.length > 0 ? findServicesByTokens(addOnTokens, "ADDON") : Promise.resolve(new Map()),
  ]);

  const resolvedServices: IServiceDocument[] = [];
  const seenServiceObjectIds = new Set<string>();

  for (const token of serviceTokens) {
    const doc =
      serviceLookup.get(token) || serviceLookup.get(token.toLowerCase());
    if (!doc) {
      throw new BookingHttpError(
        404,
        "SERVICE_NOT_FOUND",
        `Selected service "${token}" does not exist or is inactive`
      );
    }
    const idStr = doc._id.toString();
    if (!seenServiceObjectIds.has(idStr)) {
      seenServiceObjectIds.add(idStr);
      resolvedServices.push(doc);
    }
  }

  const selectedWebsiteCats = new Set(
    resolvedServices.map((s) => s.websiteCategoryId).filter(Boolean)
  );

  const resolvedAddOns: IServiceDocument[] = [];
  const seenAddOnObjectIds = new Set<string>();

  for (const token of addOnTokens) {
    const doc = addOnLookup.get(token) || addOnLookup.get(token.toLowerCase());
    if (!doc) {
      throw new BookingHttpError(
        404,
        "ADDON_NOT_FOUND",
        `Selected add-on "${token}" does not exist or is inactive`
      );
    }
    if (
      Array.isArray(doc.addOnCategoryIds) &&
      doc.addOnCategoryIds.length > 0 &&
      selectedWebsiteCats.size > 0 &&
      !doc.addOnCategoryIds.some((c: string) => selectedWebsiteCats.has(c as any))
    ) {
      throw new BookingHttpError(
        400,
        "INVALID_ADDON",
        `Add-on "${doc.name}" is not applicable to the selected service categories`
      );
    }
    const idStr = doc._id.toString();
    if (!seenAddOnObjectIds.has(idStr)) {
      seenAddOnObjectIds.add(idStr);
      resolvedAddOns.push(doc);
    }
  }

  const serviceDurationMinutes =
    resolvedServices.reduce((sum, s) => sum + s.durationMinutes, 0) +
    resolvedAddOns.reduce((sum, a) => sum + a.durationMinutes, 0);

  const maxExplicitBuffer = Math.max(
    0,
    ...resolvedServices.map((s) => s.bufferTimeMinutes || 0)
  );
  const bufferTimeMinutes = Math.max(
    siteConfig.bookingRules.bufferMin,
    maxExplicitBuffer
  );

  const totalAmount =
    resolvedServices.reduce((sum, s) => sum + s.price, 0) +
    resolvedAddOns.reduce((sum, a) => sum + a.price, 0);

  const totalFrom = resolvedServices.some((s) => Boolean(s.priceFrom));

  return {
    services: resolvedServices,
    addOns: resolvedAddOns,
    serviceDurationMinutes,
    bufferTimeMinutes,
    totalAmount,
    totalFrom,
  };
}

export interface SlotCandidate {
  time: string;
  startMin: number;
  available: boolean;
  freeResourceKeys: string[]; // Staff ObjectId strings OR "CAP_1".."CAP_n"
  staffCandidates: Array<{ id: string; name: string }>;
}

export interface DateAvailabilityResult {
  date: string;
  closed: boolean;
  closedReason?: string;
  mode: "STAFF" | "CAPACITY";
  openTime?: string;
  closeTime?: string;
  slots: SlotCandidate[];
}

function getEffectiveBufferFromAppointment(apt: any): number {
  if (typeof apt.bufferTimeMinutes === "number") return apt.bufferTimeMinutes;
  if (apt.occupiedEndAt && apt.endAt) {
    return Math.max(
      0,
      Math.round(
        (new Date(apt.occupiedEndAt).getTime() - new Date(apt.endAt).getTime()) /
          60_000
      )
    );
  }
  return siteConfig.bookingRules.bufferMin;
}

/**
 * Unified availability engine used by `/api/v1/public/slots`, `/api/v1/public/bookings`,
 * and `/api/v1/public/bookings/[reference]/reschedule`.
 */
export async function computeDateAvailability(options: {
  date: string;
  serviceObjectIds: mongoose.Types.ObjectId[];
  serviceDurationMinutes: number;
  bufferTimeMinutes: number;
  staffId?: string;
  excludeAppointmentId?: mongoose.Types.ObjectId | string;
  referenceNow?: Date;
  enforceMinNotice?: boolean;
}): Promise<DateAvailabilityResult> {
  const {
    date,
    serviceObjectIds,
    serviceDurationMinutes,
    bufferTimeMinutes,
    staffId,
    excludeAppointmentId,
    referenceNow = new Date(),
    enforceMinNotice = true,
  } = options;

  if (!isValidDateStr(date)) {
    throw new BookingHttpError(400, "INVALID_DATE", "Date must be a valid YYYY-MM-DD calendar date");
  }

  const nowKolkata = getKolkataNow(referenceNow);
  if (date < nowKolkata.date) {
    throw new BookingHttpError(
      400,
      "INVALID_DATE",
      "Cannot check or book appointments for past dates"
    );
  }

  const dayOfWeek = getKolkataWeekday(date);
  const salonDay = siteConfig.salonHours[dayOfWeek];
  if (!salonDay) {
    return {
      date,
      closed: true,
      closedReason: "Salon is closed on this day",
      mode: "STAFF",
      slots: [],
    };
  }

  const salonOpenMin = timeToMinutes(salonDay.open);
  const salonCloseMin = timeToMinutes(salonDay.close);
  const minNotice = enforceMinNotice ? siteConfig.bookingRules.minNoticeMin : 0;
  const earliestAllowedStartMin =
    date === nowKolkata.date ? nowKolkata.minutes + minNotice : -Infinity;

  // Validate explicit staffId if requested
  if (staffId) {
    if (!mongoose.Types.ObjectId.isValid(staffId)) {
      throw new BookingHttpError(400, "INVALID_STAFF_ID", "Invalid staffId format");
    }
    const requestedStaff = await Staff.findOne({ _id: staffId, isActive: true }).lean();
    if (!requestedStaff) {
      throw new BookingHttpError(404, "STAFF_NOT_FOUND", "Selected staff member was not found or is inactive");
    }
    if (Array.isArray(requestedStaff.specialties) && requestedStaff.specialties.length > 0) {
      const specialtySet = new Set(requestedStaff.specialties.map((id) => id.toString()));
      const canPerformAll = serviceObjectIds.every((id) => specialtySet.has(id.toString()));
      if (!canPerformAll) {
        throw new BookingHttpError(
          409,
          "STAFF_UNAVAILABLE",
          "Selected staff member does not perform all requested services"
        );
      }
    }
  }

  const allActiveStaff = await Staff.find({ isActive: true }).lean();
  const mode: "STAFF" | "CAPACITY" = allActiveStaff.length > 0 ? "STAFF" : "CAPACITY";

  // Pre-filter staff eligible for requested services and working on this day
  const eligibleStaffToday = allActiveStaff.filter((s) => {
    if (staffId && s._id.toString() !== staffId) return false;
    if (Array.isArray(s.specialties) && s.specialties.length > 0) {
      const specialtySet = new Set(s.specialties.map((id) => id.toString()));
      if (!serviceObjectIds.every((id) => specialtySet.has(id.toString()))) {
        return false;
      }
    }
    const shift = s.workingHours.find((h) => h.day === dayOfWeek);
    return Boolean(shift && shift.isAvailable);
  });

  const aptFilter: any = {
    date,
    status: { $in: ["PENDING", "CONFIRMED", "IN_SERVICE"] },
  };
  if (excludeAppointmentId) {
    aptFilter._id = { $ne: excludeAppointmentId };
  }

  const existingAppointments = await Appointment.find(aptFilter)
    .select("staffId startTime endTime endAt occupiedEndAt bufferTimeMinutes slotLocks")
    .lean();

  const normalizedApts = existingAppointments.map((apt) => {
    const startMin = timeToMinutes(apt.startTime);
    const serviceEndMin = timeToMinutes(apt.endTime);
    const aptBuf = getEffectiveBufferFromAppointment(apt);
    const occupiedEndMin =
      apt.occupiedEndAt && apt.startTime
        ? Math.max(serviceEndMin, getMinutesOnKolkataDate(date, new Date(apt.occupiedEndAt)))
        : serviceEndMin + aptBuf;
    return {
      staffId: apt.staffId?.toString() || null,
      startMin,
      occupiedEndMin,
      slotLocks: Array.isArray(apt.slotLocks) ? apt.slotLocks : [],
    };
  });

  const intervalStep = siteConfig.bookingRules.slotIntervalMin;
  const slots: SlotCandidate[] = [];

  for (
    let startMin = salonOpenMin;
    startMin + serviceDurationMinutes <= salonCloseMin;
    startMin += intervalStep
  ) {
    const endServiceMin = startMin + serviceDurationMinutes;
    const endOccupiedMin = endServiceMin + bufferTimeMinutes;

    if (startMin < earliestAllowedStartMin) {
      slots.push({
        time: minutesToTime(startMin),
        startMin,
        available: false,
        freeResourceKeys: [],
        staffCandidates: [],
      });
      continue;
    }

    if (mode === "STAFF") {
      const freeStaff: Array<{ id: string; name: string }> = [];

      for (const staff of eligibleStaffToday) {
        const shift = staff.workingHours.find((h) => h.day === dayOfWeek);
        if (!shift || !shift.isAvailable) continue;

        const shiftStart = timeToMinutes(shift.startTime);
        const shiftEnd = timeToMinutes(shift.endTime);

        if (startMin < shiftStart || endServiceMin > shiftEnd) {
          continue;
        }

        const staffIdStr = staff._id.toString();
        const hasConflict = normalizedApts.some((apt) => {
          if (apt.staffId && apt.staffId !== staffIdStr) return false;
          // Unassigned legacy appointment still blocks shared slot if present
          return startMin < apt.occupiedEndMin && endOccupiedMin > apt.startMin;
        });

        if (!hasConflict) {
          freeStaff.push({ id: staffIdStr, name: staff.name });
        }
      }

      slots.push({
        time: minutesToTime(startMin),
        startMin,
        available: freeStaff.length > 0,
        freeResourceKeys: freeStaff.map((s) => s.id),
        staffCandidates: freeStaff,
      });
    } else {
      // CAPACITY MODE (no named stylists configured)
      const overlapping = normalizedApts.filter(
        (apt) => startMin < apt.occupiedEndMin && endOccupiedMin > apt.startMin
      );
      const capacity = siteConfig.bookingRules.capacity;
      const freeKeys: string[] = [];

      if (overlapping.length < capacity) {
        const startStr = minutesToTime(startMin);
        const endOccupiedStr = minutesToTime(endOccupiedMin);
        const usedLockSet = new Set(overlapping.flatMap((a) => a.slotLocks));

        for (let capIdx = 1; capIdx <= capacity; capIdx++) {
          const resourceKey = `CAP_${capIdx}`;
          const candidateTokens = generateSlotLockTokens(
            date,
            resourceKey,
            startStr,
            endOccupiedStr
          );
          if (!candidateTokens.some((tok) => usedLockSet.has(tok))) {
            freeKeys.push(resourceKey);
          }
        }
      }

      slots.push({
        time: minutesToTime(startMin),
        startMin,
        available: freeKeys.length > 0,
        freeResourceKeys: freeKeys,
        staffCandidates: [],
      });
    }
  }

  return {
    date,
    closed: false,
    mode,
    openTime: salonDay.open,
    closeTime: salonDay.close,
    slots,
  };
}

/**
 * Finds the first available slot within the next `bookingWindowDays` in Asia/Kolkata.
 */
export async function findNextAvailableSlot(options: {
  serviceObjectIds: mongoose.Types.ObjectId[];
  serviceDurationMinutes: number;
  bufferTimeMinutes: number;
  staffId?: string;
  fromDate?: string;
  referenceNow?: Date;
}): Promise<{ date: string; time: string; startMin: number } | null> {
  const {
    serviceObjectIds,
    serviceDurationMinutes,
    bufferTimeMinutes,
    staffId,
    fromDate,
    referenceNow = new Date(),
  } = options;

  const nowKolkata = getKolkataNow(referenceNow);
  const startDate =
    fromDate && isValidDateStr(fromDate) && fromDate > nowKolkata.date
      ? fromDate
      : nowKolkata.date;

  const windowDays = siteConfig.bookingRules.bookingWindowDays;
  for (let i = 0; i < windowDays; i++) {
    const candidateDate = addDaysToDateStr(startDate, i);
    const availability = await computeDateAvailability({
      date: candidateDate,
      serviceObjectIds,
      serviceDurationMinutes,
      bufferTimeMinutes,
      staffId,
      referenceNow,
      enforceMinNotice: true,
    });
    const first = availability.slots.find((s) => s.available);
    if (first) {
      return {
        date: candidateDate,
        time: first.time,
        startMin: first.startMin,
      };
    }
  }

  return null;
}

/**
 * Checks whether a specific requested slot (potentially on a non-15-min CRM boundary or 15-min boundary)
 * is currently bookable, returning ordered lock resource candidates (`{ resourceKey, staffId?, staffName }`).
 */
export async function validateSlotForBooking(options: {
  date: string;
  startTime: string;
  serviceObjectIds: mongoose.Types.ObjectId[];
  serviceDurationMinutes: number;
  bufferTimeMinutes: number;
  staffId?: string;
  excludeAppointmentId?: mongoose.Types.ObjectId | string;
  referenceNow?: Date;
  enforceMinNotice?: boolean;
}): Promise<{
  startMin: number;
  endTime: string;
  occupiedEndTime: string;
  startAt: Date;
  endAt: Date;
  occupiedEndAt: Date;
  candidates: Array<{
    resourceKey: string;
    staffId?: string;
    staffName: string;
  }>;
}> {
  const {
    date,
    startTime,
    serviceObjectIds,
    serviceDurationMinutes,
    bufferTimeMinutes,
    staffId,
    excludeAppointmentId,
    referenceNow = new Date(),
    enforceMinNotice = true,
  } = options;

  if (!isValidDateStr(date)) {
    throw new BookingHttpError(400, "INVALID_DATE", "Date must be a valid YYYY-MM-DD calendar date");
  }

  const nowKolkata = getKolkataNow(referenceNow);
  if (date < nowKolkata.date) {
    throw new BookingHttpError(400, "INVALID_DATE", "Cannot book appointments for past dates");
  }

  const startMin = timeToMinutes(startTime);
  if (date === nowKolkata.date) {
    if (startMin <= nowKolkata.minutes) {
      throw new BookingHttpError(
        400,
        "PAST_TIME_SLOT",
        "Cannot book a time slot that has already passed today"
      );
    }
    const minNotice = enforceMinNotice ? siteConfig.bookingRules.minNoticeMin : 0;
    if (startMin < nowKolkata.minutes + minNotice) {
      throw new BookingHttpError(
        400,
        "INSUFFICIENT_NOTICE",
        `Online bookings require at least ${minNotice} minutes advance notice`
      );
    }
  }

  const dayOfWeek = getKolkataWeekday(date);
  const salonDay = siteConfig.salonHours[dayOfWeek];
  if (!salonDay) {
    throw new BookingHttpError(
      409,
      "SALON_CLOSED",
      "Tukasa Salon is closed on Mondays. Please select another day."
    );
  }

  const salonOpenMin = timeToMinutes(salonDay.open);
  const salonCloseMin = timeToMinutes(salonDay.close);
  const endServiceMin = startMin + serviceDurationMinutes;
  const endOccupiedMin = endServiceMin + bufferTimeMinutes;

  if (startMin < salonOpenMin || endServiceMin > salonCloseMin) {
    throw new BookingHttpError(
      400,
      "OUTSIDE_SALON_HOURS",
      `Selected time falls outside salon hours (${salonDay.open} – ${salonDay.close})`
    );
  }

  if (staffId && !mongoose.Types.ObjectId.isValid(staffId)) {
    throw new BookingHttpError(400, "INVALID_STAFF_ID", "Invalid staffId format");
  }

  const allActiveStaff = await Staff.find({ isActive: true }).lean();
  const endTime = minutesToTime(endServiceMin);
  const occupiedEndTime = minutesToTime(endOccupiedMin);
  const startAt = parseKolkataDateTime(date, startTime);
  const endAt = parseKolkataDateTime(date, endTime);
  const occupiedEndAt = parseKolkataDateTime(date, occupiedEndTime);

  const aptFilter: any = {
    date,
    status: { $in: ["PENDING", "CONFIRMED", "IN_SERVICE"] },
  };
  if (excludeAppointmentId) {
    aptFilter._id = { $ne: excludeAppointmentId };
  }
  const existingAppointments = await Appointment.find(aptFilter)
    .select("staffId startTime endTime endAt occupiedEndAt bufferTimeMinutes slotLocks")
    .lean();

  const normalizedApts = existingAppointments.map((apt) => {
    const sMin = timeToMinutes(apt.startTime);
    const eMin = timeToMinutes(apt.endTime);
    const aptBuf = getEffectiveBufferFromAppointment(apt);
    const occEndMin = apt.occupiedEndAt
      ? Math.max(eMin, getMinutesOnKolkataDate(date, new Date(apt.occupiedEndAt)))
      : eMin + aptBuf;
    return {
      staffId: apt.staffId?.toString() || null,
      startMin: sMin,
      occupiedEndMin: occEndMin,
      slotLocks: Array.isArray(apt.slotLocks) ? apt.slotLocks : [],
    };
  });

  if (allActiveStaff.length > 0) {
    if (staffId) {
      const staff = allActiveStaff.find((s) => s._id.toString() === staffId);
      if (!staff) {
        throw new BookingHttpError(404, "STAFF_NOT_FOUND", "Selected staff member was not found or is inactive");
      }
      if (Array.isArray(staff.specialties) && staff.specialties.length > 0) {
        const specSet = new Set(staff.specialties.map((id) => id.toString()));
        if (!serviceObjectIds.every((id) => specSet.has(id.toString()))) {
          throw new BookingHttpError(
            409,
            "STAFF_UNAVAILABLE",
            "Selected staff member does not offer all requested services"
          );
        }
      }
      const shift = staff.workingHours.find((h) => h.day === dayOfWeek);
      if (!shift || !shift.isAvailable) {
        throw new BookingHttpError(
          409,
          "STAFF_UNAVAILABLE",
          `${staff.name} is not working on this day`
        );
      }
      if (startMin < timeToMinutes(shift.startTime) || endServiceMin > timeToMinutes(shift.endTime)) {
        throw new BookingHttpError(
          409,
          "STAFF_UNAVAILABLE",
          `Requested slot falls outside ${staff.name}'s shift (${shift.startTime} – ${shift.endTime})`
        );
      }

      const conflict = normalizedApts.some((apt) => {
        if (apt.staffId && apt.staffId !== staffId) return false;
        return startMin < apt.occupiedEndMin && endOccupiedMin > apt.startMin;
      });
      if (conflict) {
        throw new BookingHttpError(
          409,
          "SLOT_ALREADY_BOOKED",
          "The requested time slot is no longer available for this stylist"
        );
      }

      return {
        startMin,
        endTime,
        occupiedEndTime,
        startAt,
        endAt,
        occupiedEndAt,
        candidates: [
          {
            resourceKey: staffId,
            staffId,
            staffName: staff.name,
          },
        ],
      };
    }

    // "Any available stylist": collect all eligible conflict-free staff
    const candidates: Array<{ resourceKey: string; staffId: string; staffName: string }> = [];
    for (const staff of allActiveStaff) {
      if (Array.isArray(staff.specialties) && staff.specialties.length > 0) {
        const specSet = new Set(staff.specialties.map((id) => id.toString()));
        if (!serviceObjectIds.every((id) => specSet.has(id.toString()))) continue;
      }
      const shift = staff.workingHours.find((h) => h.day === dayOfWeek);
      if (!shift || !shift.isAvailable) continue;
      if (startMin < timeToMinutes(shift.startTime) || endServiceMin > timeToMinutes(shift.endTime)) {
        continue;
      }
      const sId = staff._id.toString();
      const conflict = normalizedApts.some((apt) => {
        if (apt.staffId && apt.staffId !== sId) return false;
        return startMin < apt.occupiedEndMin && endOccupiedMin > apt.startMin;
      });
      if (!conflict) {
        candidates.push({ resourceKey: sId, staffId: sId, staffName: staff.name });
      }
    }

    if (candidates.length === 0) {
      throw new BookingHttpError(
        409,
        "SLOT_ALREADY_BOOKED",
        "No stylists are available for the selected date and time slot"
      );
    }

    return {
      startMin,
      endTime,
      occupiedEndTime,
      startAt,
      endAt,
      occupiedEndAt,
      candidates,
    };
  }

  // Capacity mode when no active staff exist
  if (staffId) {
    throw new BookingHttpError(404, "STAFF_NOT_FOUND", "Selected staff member was not found");
  }

  const capacity = siteConfig.bookingRules.capacity;
  const overlapping = normalizedApts.filter(
    (apt) => startMin < apt.occupiedEndMin && endOccupiedMin > apt.startMin
  );

  if (overlapping.length >= capacity) {
    throw new BookingHttpError(
      409,
      "SLOT_ALREADY_BOOKED",
      "The requested time slot is fully booked. Please select another time."
    );
  }

  const usedLockSet = new Set(overlapping.flatMap((a) => a.slotLocks));
  const candidates: Array<{ resourceKey: string; staffName: string }> = [];

  for (let capIdx = 1; capIdx <= capacity; capIdx++) {
    const resourceKey = `CAP_${capIdx}`;
    const lockTokens = generateSlotLockTokens(date, resourceKey, startTime, occupiedEndTime);
    if (!lockTokens.some((t) => usedLockSet.has(t))) {
      candidates.push({ resourceKey, staffName: "Salon Specialist" });
    }
  }

  if (candidates.length === 0) {
    throw new BookingHttpError(
      409,
      "SLOT_ALREADY_BOOKED",
      "The requested time slot is fully booked. Please select another time."
    );
  }

  return {
    startMin,
    endTime,
    occupiedEndTime,
    startAt,
    endAt,
    occupiedEndAt,
    candidates,
  };
}
