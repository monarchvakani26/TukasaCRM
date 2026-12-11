export interface AppointmentSummaryResult {
  serviceName: string;
  serviceNames: string[];
  serviceCategory: string;
  durationMinutes: number;
  bufferTimeMinutes: number;
  totalAmount: number;
  services: Array<{
    serviceId: string;
    slug?: string;
    name: string;
    category: string;
    durationMinutes: number;
    bufferTimeMinutes: number;
    price: number;
    priceFrom?: boolean;
  }>;
  addOns: Array<{
    serviceId?: string;
    slug?: string;
    name: string;
    durationMinutes: number;
    price: number;
  }>;
  invoiceItems: Array<{
    description: string;
    serviceId?: string;
    quantity: number;
    unitPrice: number;
  }>;
}

/**
 * Normalizes both legacy single-service appointments and new multi-service + add-on appointments
 * into a unified summary for CRM tables, Dashboard, Invoices, and WhatsApp templates.
 */
export function resolveAppointmentSummary(apt: any): AppointmentSummaryResult {
  const populatedService = apt?.serviceId && typeof apt.serviceId === "object" ? apt.serviceId : null;
  const fallbackServiceId = populatedService?._id
    ? populatedService._id.toString()
    : typeof apt?.serviceId === "string"
      ? apt.serviceId
      : apt?.serviceId?.toString?.() || "";

  const rawServices = Array.isArray(apt?.services) && apt.services.length > 0 ? apt.services : null;
  const rawAddOns = Array.isArray(apt?.addOns) && apt.addOns.length > 0 ? apt.addOns : [];

  const services = rawServices
    ? rawServices.map((s: any) => ({
        serviceId: s.serviceId?.toString?.() || fallbackServiceId,
        slug: s.slug || undefined,
        name: s.name || populatedService?.name || "Salon Treatment",
        category: s.category || populatedService?.category || "OTHER",
        durationMinutes: Number(s.durationMinutes ?? populatedService?.durationMinutes ?? 45),
        bufferTimeMinutes: Number(s.bufferTimeMinutes ?? 0),
        price: Number(s.price ?? 0),
        priceFrom: Boolean(s.priceFrom),
      }))
    : [
        {
          serviceId: fallbackServiceId,
          slug: populatedService?.slug || undefined,
          name: populatedService?.name || "Salon Treatment",
          category: populatedService?.category || "OTHER",
          durationMinutes: Number(populatedService?.durationMinutes ?? 45),
          bufferTimeMinutes: Number(populatedService?.bufferTimeMinutes ?? 0),
          price: Number(apt?.price ?? populatedService?.price ?? 0),
          priceFrom: Boolean(populatedService?.priceFrom),
        },
      ];

  const addOns = rawAddOns.map((a: any) => ({
    serviceId: a.serviceId?.toString?.() || undefined,
    slug: a.slug || undefined,
    name: a.name || "Add-on",
    durationMinutes: Number(a.durationMinutes ?? 0),
    price: Number(a.price ?? 0),
  }));

  const serviceNames = [
    ...services.map((s: any) => s.name),
    ...addOns.map((a: any) => a.name),
  ];

  const durationMinutes =
    typeof apt?.totalDurationMinutes === "number" && apt.totalDurationMinutes > 0
      ? apt.totalDurationMinutes
      : typeof apt?.serviceDurationMinutes === "number" && apt.serviceDurationMinutes > 0
        ? apt.serviceDurationMinutes
        : services.reduce((sum: number, s: any) => sum + s.durationMinutes, 0) +
          addOns.reduce((sum: number, a: any) => sum + a.durationMinutes, 0);

  const bufferTimeMinutes =
    typeof apt?.bufferTimeMinutes === "number"
      ? apt.bufferTimeMinutes
      : Math.max(0, ...services.map((s: any) => s.bufferTimeMinutes || 0));

  const computedTotal =
    services.reduce((sum: number, s: any) => sum + s.price, 0) +
    addOns.reduce((sum: number, a: any) => sum + a.price, 0);

  const totalAmount =
    typeof apt?.totalAmount === "number"
      ? apt.totalAmount
      : typeof apt?.price === "number"
        ? apt.price
        : computedTotal;

  const invoiceItems = [
    ...services.map((s: any) => ({
      description: s.name,
      serviceId: s.serviceId || undefined,
      quantity: 1,
      unitPrice: s.price,
    })),
    ...addOns.map((a: any) => ({
      description: `${a.name} (Add-on)`,
      serviceId: a.serviceId || undefined,
      quantity: 1,
      unitPrice: a.price,
    })),
  ];

  return {
    serviceName: serviceNames.join(" + ") || "Salon Treatment",
    serviceNames,
    serviceCategory: services[0]?.category || "OTHER",
    durationMinutes,
    bufferTimeMinutes,
    totalAmount,
    services,
    addOns,
    invoiceItems,
  };
}
