import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Appointment } from "@/lib/db/models/Appointment";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { Invoice } from "@/lib/db/models/Invoice";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { resolveAppointmentSummary } from "@/lib/appointments/helpers";
import { getKolkataDayBounds, getKolkataWeekday } from "@/lib/booking/kolkata-time";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    // Assert authenticated CRM user
    const authUser = await requireAuthUser(["OWNER", "RECEPTIONIST", "STAFF"]);
    const canViewFinancials = authUser.role === "OWNER" || authUser.role === "RECEPTIONIST";
    await connectToDatabase();

    // Compute today's date in Indian Standard Time (IST) YYYY-MM-DD
    const now = new Date();
    const istDateStr = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);

    const { searchParams } = new URL(req.url);
    const date = searchParams.get("date") || istDateStr;

    // Start and end timestamps for the requested Asia/Kolkata date (for invoice collection aggregation)
    const { start: dayStart, end: dayEnd } = getKolkataDayBounds(date);

    // 1. Fetch Today's Appointments
    const [appointments, todayInvoices] = await Promise.all([
      Appointment.find({ date })
        .populate({ path: "customerId", model: Customer, select: "name phone" })
        .populate({
          path: "serviceId",
          model: Service,
          select: "name durationMinutes price",
        })
        .populate({ path: "staffId", model: Staff, select: "name" })
        .sort({ startTime: 1 })
        .lean(),
      canViewFinancials
        ? Invoice.find({
            createdAt: { $gte: dayStart, $lte: dayEnd },
            paymentStatus: { $ne: "REFUNDED" },
          }).lean()
        : Promise.resolve([]),
    ]);

    // 2. Compute Appointment KPIs
    let completedCount = 0;
    let inServiceCount = 0;
    let upcomingCount = 0;
    let estimatedRevenue = 0;
    const uniqueCustomerIds = new Set<string>();

    for (const apt of appointments) {
      if (apt.customerId) {
        uniqueCustomerIds.add((apt.customerId as any)._id.toString());
      }

      if (apt.status === "COMPLETED") {
        completedCount++;
        estimatedRevenue += apt.price || 0;
      } else if (apt.status === "IN_SERVICE") {
        inServiceCount++;
        estimatedRevenue += apt.price || 0;
      } else if (apt.status === "CONFIRMED" || apt.status === "PENDING") {
        upcomingCount++;
        estimatedRevenue += apt.price || 0;
      }
    }

    // 3. Compute Daily Billing & Payment Collection Summary (Requirement 14)
    let todayBilledTotal = 0;
    let todayCollectedTotal = 0;
    let todayPendingBalance = 0;
    let cashCollection = 0;
    let upiCollection = 0;
    let cardCollection = 0;

    for (const inv of todayInvoices) {
      todayBilledTotal += inv.total || 0;
      todayCollectedTotal += inv.paidAmount || 0;
      todayPendingBalance += inv.balanceAmount || 0;

      for (const p of inv.payments || []) {
        if (p.method === "CASH") cashCollection += p.amount || 0;
        else if (p.method === "UPI") upiCollection += p.amount || 0;
        else if (p.method === "CARD") cardCollection += p.amount || 0;
      }
    }

    // 4. Count Stylists on Duty Today
    const dayOfWeek = getKolkataWeekday(date);

    const activeStaff = await Staff.find({ isActive: true }).lean();
    const stylistsOnDutyCount = activeStaff.filter((s) => {
      const schedule = s.workingHours.find((h) => h.day === dayOfWeek);
      return schedule && schedule.isAvailable;
    }).length;

    // 5. Format appointments for UI table
    const formattedAppointments = appointments.map((apt) => {
      const customer = apt.customerId as any;
      const staff = apt.staffId as any;
      const summary = resolveAppointmentSummary(apt);

      return {
        id: apt._id.toString(),
        reference: apt.bookingReference,
        customerId: customer?._id ? customer._id.toString() : "",
        customerName: customer?.name || "Walk-In Guest",
        customerPhone: customer?.phone || "",
        serviceId: summary.services[0]?.serviceId || "",
        serviceName: summary.serviceName,
        durationMinutes: summary.durationMinutes,
        staffName: staff?.name || "Unassigned",
        time: apt.startTime,
        endTime: apt.endTime,
        price: summary.totalAmount,
        status: apt.status,
        source: apt.source,
      };
    });

    return apiSuccess({
      date,
      metrics: {
        totalAppointments: appointments.length,
        completedAppointments: completedCount,
        inServiceAppointments: inServiceCount,
        upcomingAppointments: upcomingCount,
        estimatedRevenue,
        expectedClientsCount: uniqueCustomerIds.size,
        activeStaffCount: stylistsOnDutyCount || activeStaff.length,
        // Daily Collection Summaries (OWNER & RECEPTIONIST only)
        ...(canViewFinancials
          ? {
              collections: {
                billed: Math.round(todayBilledTotal * 100) / 100,
                collected: Math.round(todayCollectedTotal * 100) / 100,
                pending: Math.round(todayPendingBalance * 100) / 100,
                byMethod: {
                  cash: Math.round(cashCollection * 100) / 100,
                  upi: Math.round(upiCollection * 100) / 100,
                  card: Math.round(cardCollection * 100) / 100,
                },
                invoicesCount: todayInvoices.length,
              },
            }
          : {}),
      },
      appointments: formattedAppointments,
    });
  } catch (error: any) {
    console.error("Dashboard API error:", error);
    if (error.message?.includes("FORBIDDEN")) {
      return apiError("Access forbidden", "FORBIDDEN", 403);
    }
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Authentication required", "UNAUTHORIZED", 401);
    }
    return apiError(
      error.message || "Failed to load dashboard operational data",
      "SERVER_ERROR",
      500
    );
  }
}
