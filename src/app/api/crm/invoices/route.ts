import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Invoice } from "@/lib/db/models/Invoice";
import { Customer } from "@/lib/db/models/Customer";
import { Appointment } from "@/lib/db/models/Appointment";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { normalizePhone, generateInvoiceNumber } from "@/lib/utils";
import { z } from "zod";

export const dynamic = "force-dynamic";

const InvoiceItemSchema = z.object({
  description: z.string().min(1, "Description is required"),
  serviceId: z.string().optional(),
  quantity: z.number().min(1).default(1),
  unitPrice: z.number().min(0),
  amount: z.number().min(0),
});

const CreateInvoiceSchema = z.object({
  customerId: z.string().optional(),
  customerName: z.string().optional(),
  customerPhone: z.string().optional(),
  appointmentId: z.string().optional(),
  items: z.array(InvoiceItemSchema).min(1, "At least one item is required"),
  subtotal: z.number().min(0),
  discount: z.number().min(0).default(0),
  tax: z.number().min(0).default(0),
  total: z.number().min(0),
  paymentStatus: z.enum(["PENDING", "PAID", "PARTIAL", "REFUNDED"]).default("PAID"),
  paymentMethod: z.enum(["UPI", "CASH", "CARD", "ONLINE"]).optional(),
  notes: z.string().max(1000).optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));
    const status = searchParams.get("status")?.trim();
    const paymentMethod = searchParams.get("paymentMethod")?.trim();
    const search = searchParams.get("search")?.trim() || "";

    const query: any = {};
    if (status && status !== "ALL") query.paymentStatus = status;
    if (paymentMethod && paymentMethod !== "ALL") query.paymentMethod = paymentMethod;
    if (search) {
      query.$or = [
        { invoiceNumber: { $regex: search, $options: "i" } },
      ];
    }

    const skip = (page - 1) * limit;

    const [invoices, totalCount, allInvoicesMetrics] = await Promise.all([
      Invoice.find(query)
        .populate({ path: "customerId", model: Customer, select: "name phone" })
        .populate({ path: "appointmentId", model: Appointment, select: "bookingReference date startTime" })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Invoice.countDocuments(query),
      Invoice.aggregate([
        {
          $group: {
            _id: "$paymentStatus",
            totalAmount: { $sum: "$total" },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    let totalBilled = 0;
    let totalCollected = 0;
    let totalPending = 0;

    for (const m of allInvoicesMetrics) {
      totalBilled += m.totalAmount || 0;
      if (m._id === "PAID") {
        totalCollected += m.totalAmount || 0;
      } else if (m._id === "PENDING" || m._id === "PARTIAL") {
        totalPending += m.totalAmount || 0;
      }
    }

    const formatted = invoices.map((inv) => {
      const customer = inv.customerId as any;
      const appointment = inv.appointmentId as any;

      return {
        id: inv._id.toString(),
        invoiceNumber: inv.invoiceNumber,
        customerId: customer?._id?.toString() || "",
        customerName: customer?.name || "Walk-In Customer",
        customerPhone: customer?.phone || "",
        appointmentReference: appointment?.bookingReference || null,
        items: inv.items,
        subtotal: inv.subtotal,
        discount: inv.discount,
        tax: inv.tax,
        total: inv.total,
        paymentStatus: inv.paymentStatus,
        paymentMethod: inv.paymentMethod || "UNSPECIFIED",
        paidAt: inv.paidAt ? inv.paidAt.toISOString() : null,
        notes: inv.notes || "",
        createdAt: inv.createdAt.toISOString(),
      };
    });

    return apiSuccess({
      invoices: formatted,
      metrics: {
        totalBilled,
        totalCollected,
        totalPending,
        totalInvoicesCount: totalCount,
      },
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit),
      },
    });
  } catch (error: any) {
    console.error("Invoices list error:", error);
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to fetch invoices", "SERVER_ERROR", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const body = await req.json().catch(() => null);
    const parsed = CreateInvoiceSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "Invalid invoice details",
        "VALIDATION_ERROR",
        400,
        parsed.error.format()
      );
    }

    const {
      customerId,
      customerName,
      customerPhone,
      appointmentId,
      items,
      subtotal,
      discount,
      tax,
      total,
      paymentStatus,
      paymentMethod,
      notes,
    } = parsed.data;

    // 1. Resolve Customer
    let resolvedCustomerId = customerId;

    if (!resolvedCustomerId) {
      if (!customerName || !customerPhone) {
        return apiError(
          "Customer must be selected or provided with Name & Mobile number",
          "BAD_REQUEST",
          400
        );
      }

      const normalized = normalizePhone(customerPhone);
      let customer = await Customer.findOne({ phone: normalized });

      if (!customer) {
        customer = await Customer.create({
          name: customerName.trim(),
          phone: normalized,
          tags: ["Billing Client"],
          totalVisits: 0,
          totalSpend: 0,
        });
      }
      resolvedCustomerId = customer._id.toString();
    }

    // 2. Generate unique sequential invoice number
    const countThisMonth = await Invoice.countDocuments();
    const invoiceNumber = generateInvoiceNumber(countThisMonth + 1);

    const paidAt = paymentStatus === "PAID" ? new Date() : undefined;

    // 3. Create Invoice
    const invoice = await Invoice.create({
      invoiceNumber,
      customerId: resolvedCustomerId,
      appointmentId: appointmentId || undefined,
      items,
      subtotal,
      discount,
      tax,
      total,
      paymentStatus,
      paymentMethod: paymentMethod || undefined,
      paidAt,
      notes: notes?.trim() || undefined,
    });

    // 4. If paid, update customer's lifetime spend
    if (paymentStatus === "PAID") {
      await Customer.updateOne(
        { _id: resolvedCustomerId },
        {
          $inc: {
            totalSpend: total,
            totalVisits: appointmentId ? 0 : 1, // Only increment visit if not already counted via appointment
          },
          $set: {
            lastVisitAt: new Date(),
          },
        }
      );

      // If tied to an appointment, also mark appointment as completed if in service
      if (appointmentId) {
        await Appointment.updateOne(
          { _id: appointmentId, status: { $ne: "COMPLETED" } },
          { status: "COMPLETED" }
        );
      }
    }

    return apiSuccess(
      {
        id: invoice._id.toString(),
        invoiceNumber: invoice.invoiceNumber,
        total: invoice.total,
        paymentStatus: invoice.paymentStatus,
        message: "Invoice created successfully",
      },
      201
    );
  } catch (error: any) {
    console.error("Create invoice error:", error);
    if (error.message?.includes("UNAUTHORIZED")) {
      return apiError("Unauthorized", "UNAUTHORIZED", 401);
    }
    return apiError("Failed to generate invoice", "SERVER_ERROR", 500);
  }
}

