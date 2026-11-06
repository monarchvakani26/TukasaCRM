import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Appointment } from "@/lib/db/models/Appointment";
import { Customer } from "@/lib/db/models/Customer";
import { Service } from "@/lib/db/models/Service";
import { Staff } from "@/lib/db/models/Staff";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    // Assert authenticated CRM user
    await requireAuthUser(["OWNER", "RECEPTIONIST", "STAFF"]);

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

    // 1. Fetch Today's Appointments
    const appointments = await Appointment.find({ date })
      .populate({ path: "customerId", model: Customer, select: "name phone" })
      .populate({
        path: "serviceId",
        model: Service,
        select: "name durationMinutes price",
      })
      .populate({ path: "staffId", model: Staff, select: "name" })
      .sort({ startTime: 1 })
      .lean();

    // 2. Compute KPI Metrics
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

    // 3. Count Stylists on Duty Today
    const requestedDateObj = new Date(`${date}T00:00:00`);
    const dayOfWeek = requestedDateObj.getDay();

    const activeStaff = await Staff.find({ isActive: true }).lean();
    const stylistsOnDutyCount = activeStaff.filter((s) => {
      const schedule = s.workingHours.find((h) => h.day === dayOfWeek);
      return schedule && schedule.isAvailable;
    }).length;

    // 4. Format appointments for UI table
    const formattedAppointments = appointments.map((apt) => {
      const customer = apt.customerId as any;
      const service = apt.serviceId as any;
      const staff = apt.staffId as any;

      return {
        id: apt._id.toString(),
        reference: apt.bookingReference,
        customerName: customer?.name || "Walk-In Guest",
        customerPhone: customer?.phone || "",
        serviceName: service?.name || "Service",
        durationMinutes: service?.durationMinutes || 45,
        staffName: staff?.name || "Unassigned",
        time: apt.startTime,
        endTime: apt.endTime,
        price: apt.price || service?.price || 0,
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
      },
      appointments: formattedAppointments,
    });
  } catch (error: any) {
    console.error("Dashboard API error:", error);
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

