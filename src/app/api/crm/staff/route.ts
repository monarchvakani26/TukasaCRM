import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Staff } from "@/lib/db/models/Staff";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { normalizePhone } from "@/lib/utils";
import { z } from "zod";

export const dynamic = "force-dynamic";

const WorkingHourSchema = z.object({
  day: z.number().min(0).max(6),
  isAvailable: z.boolean(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
  endTime: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
});

const CreateStaffSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters").max(100),
  phone: z.string().min(10, "Phone must be at least 10 digits"),
  email: z.string().email().optional().or(z.literal("")),
  role: z.string().default("Stylist"),
  colorCode: z.string().default("#846356"),
  workingHours: z.array(WorkingHourSchema).optional(),
});

export async function GET() {
  try {
    // Both OWNER and RECEPTIONIST can read staff list to assign appointments
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const staff = await Staff.find().sort({ isActive: -1, name: 1 }).lean();

    const formatted = staff.map((s) => ({
      id: s._id.toString(),
      name: s.name,
      phone: s.phone,
      email: s.email || "",
      role: s.role,
      colorCode: s.colorCode,
      workingHours: s.workingHours,
      isActive: s.isActive,
      createdAt: s.createdAt.toISOString(),
    }));

    return apiSuccess({
      staff: formatted,
      count: formatted.length,
    });
  } catch (error: any) {
    console.error("Staff fetch error:", error);
    if (error.message?.includes("FORBIDDEN")) {
      return apiError("Forbidden", "FORBIDDEN", 403);
    }
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to fetch staff members", "SERVER_ERROR", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    // STRICT OWNER-ONLY AUTHORIZATION
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const body = await req.json().catch(() => null);
    const parsed = CreateStaffSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "Invalid staff information",
        "VALIDATION_ERROR",
        400,
        parsed.error.format()
      );
    }

    const { name, phone, email, role, colorCode, workingHours } = parsed.data;
    const normalizedPhone = normalizePhone(phone);

    const defaultSchedule = [
      { day: 1, isAvailable: true, startTime: "10:00", endTime: "19:00" },
      { day: 2, isAvailable: true, startTime: "10:00", endTime: "19:00" },
      { day: 3, isAvailable: true, startTime: "10:00", endTime: "19:00" },
      { day: 4, isAvailable: true, startTime: "10:00", endTime: "19:00" },
      { day: 5, isAvailable: true, startTime: "10:00", endTime: "19:00" },
      { day: 6, isAvailable: true, startTime: "10:00", endTime: "20:00" },
      { day: 0, isAvailable: false, startTime: "11:00", endTime: "18:00" },
    ];

    const newStaff = await Staff.create({
      name: name.trim(),
      phone: normalizedPhone,
      email: email?.trim() || undefined,
      role: role.trim(),
      colorCode: colorCode || "#846356",
      workingHours: workingHours && workingHours.length > 0 ? workingHours : defaultSchedule,
      isActive: true,
    });

    return apiSuccess(
      {
        id: newStaff._id.toString(),
        name: newStaff.name,
        message: "Staff member added successfully",
      },
      201
    );
  } catch (error: any) {
    console.error("Create staff error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only salon owners can manage staff", "FORBIDDEN", 403);
    }
    return apiError("Failed to add staff member", "SERVER_ERROR", 500);
  }
}

