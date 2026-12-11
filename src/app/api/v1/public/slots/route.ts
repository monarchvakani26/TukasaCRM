import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { GetSlotsQuerySchema } from "@/types/api";
import {
  BookingHttpError,
  computeDateAvailability,
  findNextAvailableSlot,
  resolveCatalogSelection,
} from "@/lib/booking/scheduling";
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

function parseListParam(searchParams: URLSearchParams, key: string): string[] {
  const repeated = searchParams.getAll(key);
  const combined = repeated
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter(Boolean);
  return Array.from(new Set(combined)).slice(0, 8);
}

export async function GET(req: NextRequest) {
  const corsHeaders = getCorsHeaders(req);
  const rl = await checkRateLimitAsync(req, 60, 60 * 1000, "pub_slots");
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
    const serviceIdParam = searchParams.get("serviceId") || undefined;
    const serviceIdsParam = [
      ...parseListParam(searchParams, "serviceIds"),
      ...parseListParam(searchParams, "services"),
    ];
    const addOnIdsParam = [
      ...parseListParam(searchParams, "addOnIds"),
      ...parseListParam(searchParams, "addons"),
    ];
    const nextFlag =
      searchParams.get("next") === "1" || searchParams.get("next") === "true";
    const staffIdRaw = searchParams.get("staffId") || searchParams.get("stylist") || undefined;
    const staffIdParam = staffIdRaw && staffIdRaw !== "any" ? staffIdRaw : undefined;

    const parsedQuery = GetSlotsQuerySchema.safeParse({
      serviceId: serviceIdParam,
      serviceIds: serviceIdsParam.length > 0 ? serviceIdsParam : undefined,
      addOnIds: addOnIdsParam.length > 0 ? addOnIdsParam : undefined,
      date: searchParams.get("date") || undefined,
      next: nextFlag,
      staffId: staffIdParam,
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

    const { serviceId, serviceIds, addOnIds, date, staffId, next } = parsedQuery.data;

    await connectToDatabase();

    const catalog = await resolveCatalogSelection({
      serviceId,
      serviceIds,
      addOnIds,
    });
    const serviceObjectIds = catalog.services.map((s) => s._id);

    if (next) {
      const nextSlot = await findNextAvailableSlot({
        serviceObjectIds,
        serviceDurationMinutes: catalog.serviceDurationMinutes,
        bufferTimeMinutes: catalog.bufferTimeMinutes,
        staffId,
        fromDate: date,
      });

      return apiSuccess(
        {
          next: nextSlot,
          durationMinutes: catalog.serviceDurationMinutes,
          bufferTimeMinutes: catalog.bufferTimeMinutes,
          totalAmount: catalog.totalAmount,
          totalFrom: catalog.totalFrom,
        },
        200,
        responseHeaders
      );
    }

    const result = await computeDateAvailability({
      date: date!,
      serviceObjectIds,
      serviceDurationMinutes: catalog.serviceDurationMinutes,
      bufferTimeMinutes: catalog.bufferTimeMinutes,
      staffId,
      enforceMinNotice: true,
    });

    const availableSlots = result.slots
      .filter((s) => s.available)
      .map((s) => s.time);

    return apiSuccess(
      {
        date: result.date,
        closed: result.closed,
        closedReason: result.closedReason || null,
        mode: result.mode,
        openTime: result.openTime || null,
        closeTime: result.closeTime || null,
        serviceId: catalog.services[0]._id.toString(),
        serviceIds: catalog.services.map((s) => s._id.toString()),
        serviceName: catalog.services.map((s) => s.name).join(" + "),
        durationMinutes: catalog.serviceDurationMinutes,
        bufferTimeMinutes: catalog.bufferTimeMinutes,
        totalDurationMinutes: catalog.serviceDurationMinutes,
        totalAmount: catalog.totalAmount,
        totalFrom: catalog.totalFrom,
        availableSlots,
        slots: result.slots.map((s) => ({
          time: s.time,
          startMin: s.startMin,
          available: s.available,
        })),
        totalAvailable: availableSlots.length,
      },
      200,
      responseHeaders
    );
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

