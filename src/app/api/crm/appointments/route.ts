import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Appointment, generateSlotLockTokens } from "@/lib/db/models/Appointment";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { sendWhatsAppTemplateMessage } from "@/lib/whatsapp/client";
import {
  scheduleAppointmentReminder,
  formatKolkataDateTime,
} from "@/lib/whatsapp/scheduler";
import {
  normalizePhone,
  generateBookingReference,
} from "@/lib/utils";
import { resolveAppointmentSummary } from "@/lib/appointments/helpers";
import {
  minutesToTime,
  parseKolkataDateTime,
  timeToMinutes,
} from "@/lib/booking/kolkata-time";
import { z } from "zod";

export const dynamic = "force-dynamic";

const CreateCrmAppointmentSchema = z
  .object({
    serviceId: z.string().min(1).optional(),
    serviceIds: z.array(z.string().min(1)).min(1).max(8).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
    startTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
    customerId: z.string().optional(),
    customerName: z.string().optional(),
    customerPhone: z.string().optional(),
    staffId: z.string().optional(),
    source: z.enum(["WALK_IN", "PHONE_BOOKING", "ONLINE_BOOKING"]).default("WALK_IN"),
    notes: z.string().max(1000).optional(),
  })
  .refine(
    (data) => Boolean(data.serviceId?.trim() || (data.serviceIds && data.serviceIds.length > 0)),
    { message: "Service selection is required" }
  );

export async function GET(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST", "STAFF"]);
    await connectToDatabase();

    const { searchParams } = new URL(req.url);
    const date = searchParams.get("date");
    const status = searchParams.get("status");
    const staffId = searchParams.get("staffId");

    const query: any = {};
    if (date) query.date = date;
    if (status && status !== "ALL") {
      if (status.includes(",")) {
        query.status = { $in: status.split(",").map((s) => s.trim()) };
      } else {
        query.status = status;
      }
    }
    if (staffId && staffId !== "ALL") query.staffId = staffId;

    const appointments = await Appointment.find(query)
      .populate({ path: "customerId", model: Customer, select: "name phone notes tags" })
      .populate({ path: "serviceId", model: Service, select: "name durationMinutes price category" })
      .populate({ path: "staffId", model: Staff, select: "name role colorCode" })
      .sort({ date: -1, startTime: 1 })
      .limit(200)
      .lean();

    const formatted = appointments.map((apt) => {
      const customer = apt.customerId as any;
      const staff = apt.staffId as any;
      const summary = resolveAppointmentSummary(apt);

      return {
        id: apt._id.toString(),
        reference: apt.bookingReference,
        customerId: customer?._id ? customer._id.toString() : "",
        customerName: customer?.name || "Walk-In Client",
        customerPhone: customer?.phone || "",
        serviceId: summary.services[0]?.serviceId || "",
        serviceName: summary.serviceName,
        serviceNames: summary.serviceNames,
        serviceCategory: summary.serviceCategory,
        durationMinutes: summary.durationMinutes,
        bufferTimeMinutes: summary.bufferTimeMinutes,
        services: summary.services,
        addOns: summary.addOns,
        invoiceItems: summary.invoiceItems,
        staffId: staff?._id ? staff._id.toString() : "",
        staffName: staff?.name || "Unassigned",
        staffColor: staff?.colorCode || "#846356",
        date: apt.date,
        time: apt.startTime,
        endTime: apt.endTime,
        price: summary.totalAmount,
        status: apt.status,
        source: apt.source,
        notes: apt.notes || "",
        confirmationSentAt: apt.confirmationSentAt ? apt.confirmationSentAt.toISOString() : null,
        reminderSentAt: apt.reminderSentAt ? apt.reminderSentAt.toISOString() : null,
        createdAt: apt.createdAt.toISOString(),
      };
    });

    return apiSuccess({
      appointments: formatted,
      count: formatted.length,
    });
  } catch (error: any) {
    console.error("Appointments fetch error:", error);
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to fetch appointments", "SERVER_ERROR", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const body = await req.json().catch(() => null);
    const parsed = CreateCrmAppointmentSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "Invalid appointment details",
        "VALIDATION_ERROR",
        400,
        parsed.error.format()
      );
    }

    const {
      serviceId,
      serviceIds,
      date,
      startTime,
      customerId,
      customerName,
      customerPhone,
      staffId,
      source,
      notes,
    } = parsed.data;

    // 1. Resolve Customer
    let resolvedCustomerId = customerId?.trim() || undefined;

    if (resolvedCustomerId) {
      if (!mongoose.Types.ObjectId.isValid(resolvedCustomerId)) {
        return apiError("Invalid customer ID format", "INVALID_CUSTOMER_ID", 400);
      }
      const existingCustomer = await Customer.findById(resolvedCustomerId).select("_id");
      if (!existingCustomer) {
        return apiError("Selected customer was not found", "CUSTOMER_NOT_FOUND", 404);
      }
    } else {
      if (!customerName || customerName.trim().length < 2 || !customerPhone) {
        return apiError(
          "Please select an existing customer or provide a valid name and 10-digit phone number",
          "BAD_REQUEST",
          400
        );
      }

      const normalizedPhone = normalizePhone(customerPhone);
      if (normalizedPhone.length !== 10) {
        return apiError(
          "Please enter a valid 10-digit Indian mobile number",
          "INVALID_PHONE",
          400
        );
      }

      let customer = await Customer.findOne({ phone: normalizedPhone });

      if (!customer) {
        try {
          customer = await Customer.create({
            name: customerName.trim(),
            phone: normalizedPhone,
            tags: [source === "WALK_IN" ? "Walk-In Client" : "Phone Client"],
            whatsappConsent: "PENDING",
            whatsappConsentSource: "CRM_MANUAL",
            totalVisits: 0,
            totalSpend: 0,
          });
        } catch (createErr: any) {
          if (createErr?.code === 11000) {
            customer = await Customer.findOne({ phone: normalizedPhone });
          } else {
            throw createErr;
          }
        }
      }

      if (!customer) {
        return apiError("Failed to resolve customer record", "SERVER_ERROR", 500);
      }
      resolvedCustomerId = customer._id.toString();
    }

    // 2. Resolve Services
    const requestedServiceIds =
      serviceIds && serviceIds.length > 0 ? serviceIds : serviceId ? [serviceId] : [];
    const resolvedServices = await Service.find({ _id: { $in: requestedServiceIds } });
    const serviceById = new Map(resolvedServices.map((s) => [s._id.toString(), s]));
    const orderedServices = requestedServiceIds
      .map((id) => serviceById.get(id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));

    if (orderedServices.length === 0 || orderedServices.length !== requestedServiceIds.length) {
      return apiError("Service not found", "NOT_FOUND", 404);
    }
    if (orderedServices.some((s) => !s.isActive)) {
      return apiError(
        "Selected service is inactive and cannot be booked",
        "SERVICE_INACTIVE",
        400
      );
    }

    const totalServiceDuration = orderedServices.reduce((sum, s) => sum + s.durationMinutes, 0);
    const bufferMinutes = Math.max(0, ...orderedServices.map((s) => s.bufferTimeMinutes || 0));
    const totalPrice = orderedServices.reduce((sum, s) => sum + s.price, 0);
    const combinedServiceName = orderedServices.map((s) => s.name).join(" + ");

    const startMin = timeToMinutes(startTime);
    const endMin = startMin + totalServiceDuration;
    const endTime = minutesToTime(endMin);
    const occupiedEndTime = minutesToTime(endMin + bufferMinutes);

    const startAt = parseKolkataDateTime(date, startTime);
    const endAt = parseKolkataDateTime(date, endTime);
    const occupiedEndAt = parseKolkataDateTime(date, occupiedEndTime);

    // 3. Concurrency / Conflict Check if staff selected
    if (staffId) {
      const conflict = await Appointment.findOne({
        staffId,
        date,
        status: { $in: ["PENDING", "CONFIRMED", "IN_SERVICE"] },
        startAt: { $lt: occupiedEndAt },
        $or: [
          { occupiedEndAt: { $gt: startAt } },
          { occupiedEndAt: { $exists: false }, endAt: { $gt: startAt } },
        ],
      });

      if (conflict) {
        return apiError(
          "The selected stylist already has a conflicting appointment at this time.",
          "SLOT_CONFLICT",
          409
        );
      }
    }

    // 4. Generate Reference
    let bookingReference = generateBookingReference();
    let isUnique = false;
    let attempts = 0;
    while (!isUnique && attempts < 5) {
      const exists = await Appointment.findOne({ bookingReference });
      if (!exists) isUnique = true;
      else {
        bookingReference = generateBookingReference();
        attempts++;
      }
    }

    const slotLocks = staffId
      ? generateSlotLockTokens(date, staffId, startTime, occupiedEndTime)
      : [];

    const serviceSnapshots = orderedServices.map((s) => ({
      serviceId: s._id,
      slug: s.slug || undefined,
      name: s.name,
      category: s.category,
      durationMinutes: s.durationMinutes,
      bufferTimeMinutes: s.bufferTimeMinutes || 0,
      price: s.price,
      priceFrom: Boolean(s.priceFrom),
    }));

    const appointment = await Appointment.create({
      bookingReference,
      customerId: resolvedCustomerId,
      serviceId: orderedServices[0]._id,
      services: serviceSnapshots,
      serviceDurationMinutes: totalServiceDuration,
      bufferTimeMinutes: bufferMinutes,
      totalDurationMinutes: totalServiceDuration,
      totalAmount: totalPrice,
      staffId: staffId || undefined,
      date,
      startTime,
      endTime,
      startAt,
      endAt,
      occupiedEndAt,
      slotLocks,
      status: "CONFIRMED",
      source,
      price: totalPrice,
      notes: notes?.trim() || undefined,
    });

    // Non-blocking WhatsApp booking confirmation & 24h reminder scheduling
    Customer.findById(resolvedCustomerId)
      .then(async (custDoc) => {
        if (!custDoc || !custDoc.phone) return;

        let staffName = "Tukasa Stylist";
        if (staffId) {
          const staffDoc = await Staff.findById(staffId).select("name");
          if (staffDoc) staffName = staffDoc.name;
        }

        const { dateStr, timeStr } = formatKolkataDateTime(appointment.startAt);

        sendWhatsAppTemplateMessage({
          recipientPhone: custDoc.phone,
          templateName: "appointment_confirmation",
          customerId: custDoc._id.toString(),
          appointmentId: appointment._id.toString(),
          idempotencyKey: `confirm_${appointment.bookingReference}`,
          parameters: {
            customerName: custDoc.name || "Customer",
            serviceName: combinedServiceName,
            date: dateStr,
            time: timeStr,
            staffName,
            bookingReference: appointment.bookingReference,
          },
        })
          .then((res) => {
            if (res.success) {
              Appointment.updateOne(
                { _id: appointment._id },
                { $set: { confirmationSentAt: new Date() } }
              ).catch((e) => console.error("Error updating confirmationSentAt:", e));
            }
          })
          .catch((e) => console.error("Non-blocking CRM confirmation error:", e));

        scheduleAppointmentReminder(appointment._id).catch((e) =>
          console.error("Non-blocking CRM reminder schedule error:", e)
        );
      })
      .catch((e) => console.error("Error resolving customer for confirmation:", e));

    return apiSuccess(
      {
        id: appointment._id.toString(),
        bookingReference: appointment.bookingReference,
        status: appointment.status,
        message: "Appointment scheduled successfully",
      },
      201
    );
  } catch (error: any) {
    console.error("Create CRM appointment error:", error);
    if (error.code === 11000) {
      return apiError(
        "A scheduling conflict occurred. The stylist was just booked for this slot.",
        "SLOT_CONFLICT",
        409
      );
    }
    if (error.message?.includes("FORBIDDEN")) {
      return apiError("Forbidden", "FORBIDDEN", 403);
    }
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to create appointment", "SERVER_ERROR", 500);
  }
}

