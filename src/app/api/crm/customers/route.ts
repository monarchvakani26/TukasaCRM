import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { normalizePhone } from "@/lib/utils";
import { z } from "zod";

export const dynamic = "force-dynamic";

const CreateCustomerSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters").max(100),
  phone: z.string().min(10, "Phone number must be at least 10 digits"),
  email: z.string().email("Invalid email format").optional().or(z.literal("")),
  gender: z
    .enum(["FEMALE", "MALE", "OTHER", "PREFER_NOT_TO_SAY"])
    .optional(),
  notes: z.string().max(2000).optional(),
  tags: z.array(z.string()).optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(
      100,
      Math.max(1, parseInt(searchParams.get("limit") || "20", 10))
    );
    const search = searchParams.get("search")?.trim() || "";
    const tag = searchParams.get("tag")?.trim() || "";
    const sortBy = searchParams.get("sortBy") || "createdAt";
    const sortOrder = searchParams.get("order") === "asc" ? 1 : -1;

    const query: any = {};

    if (search) {
      const normalizedSearch = normalizePhone(search);
      query.$or = [
        { name: { $regex: search, $options: "i" } },
        { phone: { $regex: normalizedSearch || search, $options: "i" } },
      ];
    }

    if (tag) {
      query.tags = tag;
    }

    const sortOptions: Record<string, 1 | -1> = {};
    if (["lastVisitAt", "totalSpend", "totalVisits", "createdAt"].includes(sortBy)) {
      sortOptions[sortBy] = sortOrder;
    } else {
      sortOptions.createdAt = -1;
    }

    const skip = (page - 1) * limit;

    const [customers, totalCount] = await Promise.all([
      Customer.find(query)
        .sort(sortOptions)
        .skip(skip)
        .limit(limit)
        .lean(),
      Customer.countDocuments(query),
    ]);

    const formatted = customers.map((c) => ({
      id: c._id.toString(),
      name: c.name,
      phone: c.phone,
      email: c.email || "",
      gender: c.gender || "PREFER_NOT_TO_SAY",
      notes: c.notes || "",
      tags: c.tags || [],
      totalVisits: c.totalVisits || 0,
      totalSpend: c.totalSpend || 0,
      lastVisitAt: c.lastVisitAt ? c.lastVisitAt.toISOString() : null,
      createdAt: c.createdAt.toISOString(),
    }));

    return apiSuccess({
      customers: formatted,
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit),
      },
    });
  } catch (error: any) {
    console.error("Customers list error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized access", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to fetch customers directory", "SERVER_ERROR", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const body = await req.json().catch(() => null);
    const parsed = CreateCustomerSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "Invalid customer information",
        "VALIDATION_ERROR",
        400,
        parsed.error.format()
      );
    }

    const { name, phone, email, gender, notes, tags } = parsed.data;
    const normalizedPhone = normalizePhone(phone);

    if (normalizedPhone.length !== 10) {
      return apiError(
        "Phone number must be exactly 10 digits",
        "INVALID_PHONE",
        400
      );
    }

    const existing = await Customer.findOne({ phone: normalizedPhone });
    if (existing) {
      return apiError(
        "A customer with this mobile number already exists",
        "CUSTOMER_EXISTS",
        409,
        { existingId: existing._id.toString() }
      );
    }

    const customer = await Customer.create({
      name: name.trim(),
      phone: normalizedPhone,
      email: email?.trim() || undefined,
      gender: gender || "PREFER_NOT_TO_SAY",
      notes: notes?.trim() || undefined,
      tags: tags || ["Walk-In Client"],
      totalVisits: 0,
      totalSpend: 0,
    });

    return apiSuccess(
      {
        id: customer._id.toString(),
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
        message: "Customer created successfully",
      },
      201
    );
  } catch (error: any) {
    console.error("Create customer error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized access", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to create customer", "SERVER_ERROR", 500);
  }
}

