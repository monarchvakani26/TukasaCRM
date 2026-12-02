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
  address: z.string().max(300).optional(),
  notes: z.string().max(2000).optional(),
  tags: z.array(z.string()).optional(),
  status: z.enum(["ACTIVE", "INACTIVE", "VIP", "BLOCKED"]).default("ACTIVE"),
  whatsappConsent: z.enum(["CONSENTED", "OPTED_OUT", "PENDING"]).default("PENDING"),
});

export async function GET(req: NextRequest) {
  try {
    // OWNER, RECEPTIONIST and STAFF can list and search customers
    await requireAuthUser(["OWNER", "RECEPTIONIST", "STAFF"]);
    await connectToDatabase();

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(
      100,
      Math.max(1, parseInt(searchParams.get("limit") || "15", 10))
    );
    const search = searchParams.get("search")?.trim() || "";
    const status = searchParams.get("status")?.trim() || "";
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

    if (status && status !== "ALL") {
      query.status = status;
    }

    const sortOptions: Record<string, 1 | -1> = {};
    if (["lastVisitAt", "totalSpend", "totalVisits", "createdAt", "name"].includes(sortBy)) {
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
      address: c.address || "",
      notes: c.notes || "",
      tags: c.tags || [],
      status: c.status || "ACTIVE",
      whatsappConsent: c.whatsappConsent || "PENDING",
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
        totalPages: Math.ceil(totalCount / limit) || 1,
      },
    });
  } catch (error: any) {
    console.error("Customers list error:", error);
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Authentication required", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to fetch customers directory", "SERVER_ERROR", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    // Only OWNER and RECEPTIONIST can create new customers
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

    const { name, phone, email, gender, address, notes, tags, status, whatsappConsent } = parsed.data;
    const normalizedPhone = normalizePhone(phone);

    if (normalizedPhone.length !== 10) {
      return apiError(
        "Please enter a valid 10-digit Indian mobile number (e.g. 9816012345)",
        "INVALID_PHONE",
        400
      );
    }

    // Duplicate Phone-Number Prevention
    const existing = await Customer.findOne({ phone: normalizedPhone });
    if (existing) {
      return apiError(
        `A customer with mobile number +91 ${normalizedPhone} already exists: "${existing.name}". Duplicate profiles are not permitted.`,
        "DUPLICATE_PHONE_NUMBER",
        409,
        { existingId: existing._id.toString(), existingName: existing.name }
      );
    }

    // 2. Enforce WhatsApp consent compliance on customer creation
    if (whatsappConsent === "CONSENTED") {
      return apiError(
        "New customer profiles cannot be marked CONSENTED without documented evidence. Create as PENDING and use Owner Consent Management on the profile.",
        "CONSENT_REQUIRES_EVIDENCE",
        400
      );
    }

    const initialConsent = whatsappConsent === "OPTED_OUT" ? "OPTED_OUT" : "PENDING";

    const customer = await Customer.create({
      name: name.trim(),
      phone: normalizedPhone,
      email: email?.trim() || undefined,
      gender: gender || "PREFER_NOT_TO_SAY",
      address: address?.trim() || undefined,
      notes: notes?.trim() || undefined,
      tags: tags && tags.length > 0 ? tags : ["Salon Client"],
      status: status || "ACTIVE",
      whatsappConsent: initialConsent,
      whatsappConsentSource: "CRM_MANUAL",
      whatsappConsentUpdatedAt: new Date(),
      totalVisits: 0,
      totalSpend: 0,
    });

    return apiSuccess(
      {
        id: customer._id.toString(),
        name: customer.name,
        phone: customer.phone,
        status: customer.status,
        whatsappConsent: customer.whatsappConsent,
        message: "Customer added successfully",
      },
      201
    );
  } catch (error: any) {
    console.error("Create customer error:", error);
    if (error.code === 11000) {
      return apiError(
        "A customer with this mobile number already exists in the database.",
        "DUPLICATE_PHONE_NUMBER",
        409
      );
    }
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to add customers", "FORBIDDEN", 403);
    }
    return apiError("Failed to create customer", "SERVER_ERROR", 500);
  }
}
