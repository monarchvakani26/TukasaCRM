import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Staff } from "@/lib/db/models/Staff";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const staffId = params?.id;
    const body = await req.json().catch(() => null);

    const staff = await Staff.findById(staffId);
    if (!staff) {
      return apiError("Staff member not found", "NOT_FOUND", 404);
    }

    if (typeof body.isActive === "boolean") {
      staff.isActive = body.isActive;
    }
    if (typeof body.role === "string") {
      staff.role = body.role;
    }
    if (Array.isArray(body.workingHours)) {
      staff.workingHours = body.workingHours;
    }

    await staff.save();

    return apiSuccess({
      id: staff._id.toString(),
      isActive: staff.isActive,
      message: "Staff member details updated successfully",
    });
  } catch (error: any) {
    console.error("Update staff error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only salon owners can modify staff details", "FORBIDDEN", 403);
    }
    return apiError("Failed to update staff member", "SERVER_ERROR", 500);
  }
}

