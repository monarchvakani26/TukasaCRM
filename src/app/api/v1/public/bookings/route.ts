import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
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
import {
  BookingHttpError,
  resolveCatalogSelection,
  validateSlotForBooking,
} from "@/lib/booking/scheduling";
import {
  generateBookingManageToken,
  hashBookingManageToken,
} from "@/lib/booking/public-token";

export async function OPTIONS(req: NextRequest) {
  return handleOptions(req);
}

export async function POST(req: NextRequest) {
  const corsHeaders = getCorsHeaders(req);

  // Rate limit: 20 bookings per 15 minutes per IP (Shared distributed MongoDB Token Bucket)
  const rl = await checkRateLimitAsync(req, 20, 15 * 60 * 1000, "pub_bookings");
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
      serviceIds,
      addOnIds,
      date,
      startTime,
      customerName,
      customerPhone,
      customerEmail,
      staffId,
      notes,
      whatsappOptIn,
      idempotencyKey,
    } = parsed.data;

    // 2. Strict Indian 10-digit mobile number check
    const normalizedPhone = normalizePhone(customerPhone);
    if (!/^[6-9]\d{9}$/.test(normalizedPhone)) {
      return apiError(
        "Please enter a valid 10-digit Indian mobile number",
        "INVALID_PHONE",
        400,
        undefined,
        responseHeaders
      );
    }

    await connectToDatabase();

    // 3. Idempotency protection: prevent duplicate bookings on retries / double-clicks
    if (idempotencyKey) {
      const existingByIdem = await Appointment.findOne({ idempotencyKey }).lean();
      if (existingByIdem) {
        return apiError(
          "This booking request was already submitted.",
          "DUPLICATE_BOOKING",
          409,
          {
            bookingReference: existingByIdem.bookingReference,
            status: existingByIdem.status,
          },
          responseHeaders
        );
      }
    }

    // 4. Authoritative service & add-on resolution (ObjectIds and website slugs)
    const catalog = await resolveCatalogSelection({
      serviceId,
      serviceIds,
      addOnIds,
    });
    const serviceObjectIds = catalog.services.map((s) => s._id);

    // 5. Availability, timezone (+05:30 IST), buffer, working-hours & staff/capacity validation
    const slotValidation = await validateSlotForBooking({
      date,
      startTime,
      serviceObjectIds,
      serviceDurationMinutes: catalog.serviceDurationMinutes,
      bufferTimeMinutes: catalog.bufferTimeMinutes,
      staffId,
      enforceMinNotice: true,
    });

    // 6. Generate collision-resistant booking reference & secret management token
    let bookingReference = generateBookingReference();
    for (let attempts = 0; attempts < 5; attempts++) {
      const exists = await Appointment.findOne({ bookingReference }).select("_id").lean();
      if (!exists) break;
      bookingReference = generateBookingReference();
    }

    const manageToken = generateBookingManageToken();
    const publicTokenHash = hashBookingManageToken(manageToken);

    // 7. Customer Record Resolution (Safe against concurrent creation & strict consent rules)
    let customer = await Customer.findOne({ phone: normalizedPhone });
    const hasExplicitOptIn = whatsappOptIn === true;

    if (!customer) {
      try {
        const customerPayload: any = {
          name: customerName.trim(),
          phone: normalizedPhone,
          email: customerEmail?.trim() || undefined,
          tags: ["Online Booking"],
          whatsappConsent: hasExplicitOptIn ? "CONSENTED" : "PENDING",
          whatsappConsentSource: "WEB_BOOKING",
          whatsappConsentUpdatedAt: new Date(),
          totalVisits: 0,
          totalSpend: 0,
        };

        if (hasExplicitOptIn) {
          customerPayload.consentEvidence = {
            evidenceType: "DIGITAL_CHECKBOX",
            referenceId: bookingReference,
            notes: "Customer opted into WhatsApp communications during online booking",
            recordedBy: "WEB_BOOKING_PUBLIC",
            recordedAt: new Date(),
          };
          customerPayload.consentAuditLog = [
            {
              previousStatus: "PENDING",
              newStatus: "CONSENTED",
              source: "WEB_BOOKING",
              evidenceType: "DIGITAL_CHECKBOX",
              referenceId: bookingReference,
              notes: "Customer opted into WhatsApp communications during online booking",
              performedBy: "WEB_BOOKING_PUBLIC",
              performedByName: "Public Booking Form",
              timestamp: new Date(),
            },
          ];
        }

        customer = await Customer.create(customerPayload);
      } catch (custErr: any) {
        if (custErr?.code === 11000) {
          customer = await Customer.findOne({ phone: normalizedPhone });
        } else {
          throw custErr;
        }
      }
    } else {
      let modified = false;
      if (customerEmail && !customer.email) {
        customer.email = customerEmail.trim();
        modified = true;
      }

      // Only upgrade PENDING -> CONSENTED when customer explicitly checks opt-in on the form.
      // Never override OPTED_OUT and never infer consent from existing customers.
      if (hasExplicitOptIn && customer.whatsappConsent === "PENDING") {
        customer.whatsappConsent = "CONSENTED";
        customer.whatsappConsentSource = "WEB_BOOKING";
        customer.whatsappConsentUpdatedAt = new Date();
        customer.consentEvidence = {
          evidenceType: "DIGITAL_CHECKBOX",
          referenceId: bookingReference,
          notes: "Customer opted into WhatsApp communications during online booking",
          recordedBy: "WEB_BOOKING_PUBLIC",
          recordedAt: new Date(),
        };
        customer.consentAuditLog = customer.consentAuditLog || [];
        customer.consentAuditLog.push({
          previousStatus: "PENDING",
          newStatus: "CONSENTED",
          source: "WEB_BOOKING",
          evidenceType: "DIGITAL_CHECKBOX",
          referenceId: bookingReference,
          notes: "Customer opted into WhatsApp communications during online booking",
          performedBy: "WEB_BOOKING_PUBLIC",
          performedByName: "Public Booking Form",
          timestamp: new Date(),
        });
        modified = true;
      }

      if (modified) {
        await customer.save();
      }
    }

    if (!customer) {
      return apiError(
        "Failed to resolve customer record",
        "SERVER_ERROR",
        500,
        undefined,
        responseHeaders
      );
    }

    // 8. Atomic Creation across eligible staff / capacity lanes (slotLocks includes buffer time)
    const serviceSnapshots = catalog.services.map((s) => ({
      serviceId: s._id,
      slug: s.slug || undefined,
      name: s.name,
      category: s.category,
      durationMinutes: s.durationMinutes,
      bufferTimeMinutes: s.bufferTimeMinutes || 0,
      price: s.price,
      priceFrom: Boolean(s.priceFrom),
    }));

    const addOnSnapshots = catalog.addOns.map((a) => ({
      serviceId: a._id,
      slug: a.slug || undefined,
      name: a.name,
      durationMinutes: a.durationMinutes,
      price: a.price,
    }));

    let newAppointment: any = null;
    let assignedStaffName = "Salon Specialist";

    for (const candidate of slotValidation.candidates) {
      const slotLocks = generateSlotLockTokens(
        date,
        candidate.resourceKey,
        startTime,
        slotValidation.occupiedEndTime
      );

      try {
        newAppointment = await Appointment.create({
          bookingReference,
          customerId: customer._id,
          serviceId: catalog.services[0]._id,
          services: serviceSnapshots,
          addOns: addOnSnapshots.length > 0 ? addOnSnapshots : undefined,
          serviceDurationMinutes: catalog.serviceDurationMinutes,
          bufferTimeMinutes: catalog.bufferTimeMinutes,
          totalDurationMinutes: catalog.serviceDurationMinutes,
          totalAmount: catalog.totalAmount,
          staffId: candidate.staffId || undefined,
          date,
          startTime,
          endTime: slotValidation.endTime,
          startAt: slotValidation.startAt,
          endAt: slotValidation.endAt,
          occupiedEndAt: slotValidation.occupiedEndAt,
          slotLocks,
          status: "CONFIRMED",
          source: "ONLINE_BOOKING",
          price: catalog.totalAmount,
          notes: notes?.trim() || undefined,
          ...(idempotencyKey ? { idempotencyKey } : {}),
          publicTokenHash,
          ...(typeof whatsappOptIn === "boolean" ? { whatsappOptIn } : {}),
        });
        assignedStaffName = candidate.staffName;
        break;
      } catch (err: any) {
        if (err?.code === 11000) {
          if (idempotencyKey && err.message?.includes("idempotencyKey")) {
            const existingByIdem = await Appointment.findOne({ idempotencyKey }).lean();
            if (existingByIdem) {
              return apiError(
                "This booking request was already submitted.",
                "DUPLICATE_BOOKING",
                409,
                {
                  bookingReference: existingByIdem.bookingReference,
                  status: existingByIdem.status,
                },
                responseHeaders
              );
            }
          }
          // Retry next free candidate if this slot/capacity lane raced
          continue;
        }
        throw err;
      }
    }

    if (!newAppointment) {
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

    // 9. Non-blocking simulated WhatsApp confirmation & reminder scheduling
    const combinedServiceNames = [
      ...serviceSnapshots.map((s) => s.name),
      ...addOnSnapshots.map((a) => a.name),
    ].join(" + ");

    const { dateStr, timeStr } = formatKolkataDateTime(newAppointment.startAt);
    sendWhatsAppTemplateMessage({
      recipientPhone: customer.phone,
      templateName: "appointment_confirmation",
      customerId: customer._id.toString(),
      appointmentId: newAppointment._id.toString(),
      idempotencyKey: `confirm_${newAppointment.bookingReference}`,
      parameters: {
        customerName: customer.name || "Customer",
        serviceName: combinedServiceNames,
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

    // 10. Safe Public Response with raw manageToken returned ONLY at creation
    const primaryService = catalog.services[0];
    const confirmationData = {
      bookingReference: newAppointment.bookingReference,
      manageToken,
      status: newAppointment.status,
      service: {
        id: primaryService._id.toString(),
        slug: primaryService.slug || null,
        name: combinedServiceNames,
        durationMinutes: catalog.serviceDurationMinutes,
        price: catalog.totalAmount,
      },
      services: serviceSnapshots.map((s) => ({
        id: s.serviceId.toString(),
        slug: s.slug || null,
        name: s.name,
        durationMinutes: s.durationMinutes,
        price: s.price,
        priceFrom: Boolean(s.priceFrom),
      })),
      addOns: addOnSnapshots.map((a) => ({
        id: a.serviceId?.toString() || null,
        slug: a.slug || null,
        name: a.name,
        durationMinutes: a.durationMinutes,
        price: a.price,
      })),
      durationMinutes: catalog.serviceDurationMinutes,
      bufferTimeMinutes: catalog.bufferTimeMinutes,
      totalAmount: catalog.totalAmount,
      totalFrom: catalog.totalFrom,
      staffName: assignedStaffName,
      date: newAppointment.date,
      startTime: newAppointment.startTime,
      endTime: newAppointment.endTime,
      salonLocation: siteConfig.contact.address,
      contactPhone: siteConfig.contact.phone,
      instructions:
        "Please arrive 10 minutes prior to your scheduled time at Tukasa Salon.",
    };

    return apiSuccess(confirmationData, 201, responseHeaders);
  } catch (error: any) {
    if (error instanceof BookingHttpError) {
      return apiError(
        error.message,
        error.code,
        error.status,
        error.details,
        responseHeaders
      );
    }

    console.error("Error creating public appointment:", error);

    if (error.code === 11000) {
      return apiError(
        "The requested time slot has just been reserved by another client. Please pick another available slot.",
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
