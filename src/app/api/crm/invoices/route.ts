import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Invoice } from "@/lib/db/models/Invoice";
import { Customer } from "@/lib/db/models/Customer";
import { Appointment } from "@/lib/db/models/Appointment";
import { Service } from "@/lib/db/models/Service";
import { getNextInvoiceNumber } from "@/lib/db/models/Counter";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { normalizePhone } from "@/lib/utils";
import { calculateInvoiceFinancials } from "@/lib/money";
import { sendWhatsAppTemplateMessage } from "@/lib/whatsapp/client";
import { MembershipHttpError } from "@/lib/memberships/membership-service";
import { consumeOtpAndRedeemMembership } from "@/lib/memberships/otp-service";
import { MembershipRedemption } from "@/lib/db/models/MembershipRedemption";
import { z } from "zod";

export const dynamic = "force-dynamic";

const CreateInvoiceItemSchema = z.object({
  description: z.string().min(1, "Item description is required"),
  serviceId: z.string().optional(),
  quantity: z.number().min(1, "Quantity must be at least 1").default(1),
  unitPrice: z.number().min(0, "Unit price cannot be negative"),
});

const CreateInvoiceSchema = z.object({
  customerId: z.string().optional(),
  customerName: z.string().optional(),
  customerPhone: z.string().optional(),
  appointmentId: z.string().optional(),
  items: z.array(CreateInvoiceItemSchema).min(1, "At least one item is required"),
  discountType: z.enum(["FLAT", "PERCENTAGE"]).default("FLAT"),
  discountValue: z.number().min(0).default(0),
  taxRate: z.number().min(0).max(100).default(0), // Configurable: 0, 5, 18, etc.
  paidAmount: z.number().min(0).default(0),
  paymentMethod: z.enum(["UPI", "CASH", "CARD", "ONLINE"]).optional(),
  notes: z.string().max(1000).optional(),
  sendWhatsAppReceipt: z.boolean().optional().default(false),
  membershipId: z.string().optional(),
  membershipOtpId: z.string().optional(),
  billingTransactionId: z.string().trim().optional(),
  applyFreeServices: z.boolean().optional().default(true),
  selectedMonthlyBenefitCode: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "15", 10)));
    const status = searchParams.get("status")?.trim();
    const paymentMethod = searchParams.get("paymentMethod")?.trim();
    const search = searchParams.get("search")?.trim() || "";
    const date = searchParams.get("date")?.trim();

    const query: any = {};
    if (status && status !== "ALL") {
      query.paymentStatus = status;
    }
    if (paymentMethod && paymentMethod !== "ALL") {
      query["payments.method"] = paymentMethod;
    }

    if (date) {
      // Filter by date range (start of day to end of day UTC/IST)
      const startOfDay = new Date(`${date}T00:00:00.000Z`);
      const endOfDay = new Date(`${date}T23:59:59.999Z`);
      query.createdAt = { $gte: startOfDay, $lte: endOfDay };
    }

    if (search) {
      const normalized = normalizePhone(search);
      // Search by invoiceNumber or matching customer
      const matchingCustomers = await Customer.find({
        $or: [
          { name: { $regex: search, $options: "i" } },
          { phone: { $regex: normalized || search, $options: "i" } },
        ],
      }).select("_id");

      const customerIds = matchingCustomers.map((c) => c._id);

      query.$or = [
        { invoiceNumber: { $regex: search, $options: "i" } },
        { customerId: { $in: customerIds } },
      ];
    }

    const skip = (page - 1) * limit;

    const [invoices, totalCount, aggregateMetrics] = await Promise.all([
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
            totalBilled: { $sum: "$total" },
            totalPaid: { $sum: "$paidAmount" },
            totalBalance: { $sum: "$balanceAmount" },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    let totalBilled = 0;
    let totalCollected = 0;
    let totalOutstanding = 0;

    for (const m of aggregateMetrics) {
      if (m._id !== "REFUNDED") {
        totalBilled += m.totalBilled || 0;
        totalCollected += m.totalPaid || 0;
        totalOutstanding += m.totalBalance || 0;
      }
    }

    const formatted = invoices.map((inv) => {
      const customer = inv.customerId as any;
      const appointment = inv.appointmentId as any;

      return {
        id: inv._id.toString(),
        invoiceNumber: inv.invoiceNumber,
        customerId: customer?._id?.toString() || "",
        customerName: customer?.name || "Walk-In Guest",
        customerPhone: customer?.phone || "",
        appointmentReference: appointment?.bookingReference || null,
        itemsCount: inv.items?.length || 0,
        items: inv.items,
        subtotal: inv.subtotal,
        discount: inv.discount,
        discountType: inv.discountType,
        taxRate: inv.taxRate,
        taxAmount: inv.taxAmount,
        total: inv.total,
        paidAmount: inv.paidAmount,
        balanceAmount: inv.balanceAmount,
        paymentStatus: inv.paymentStatus,
        paymentMethod: inv.paymentMethod || (inv.payments?.[0]?.method) || "UNSPECIFIED",
        payments: inv.payments || [],
        paidAt: inv.paidAt ? inv.paidAt.toISOString() : null,
        receiptSentAt: inv.receiptSentAt ? inv.receiptSentAt.toISOString() : null,
        secureAccessToken: inv.secureAccessToken || null,
        notes: inv.notes || "",
        createdAt: inv.createdAt.toISOString(),
      };
    });

    return apiSuccess({
      invoices: formatted,
      metrics: {
        totalBilled: Math.round(totalBilled * 100) / 100,
        totalCollected: Math.round(totalCollected * 100) / 100,
        totalOutstanding: Math.round(totalOutstanding * 100) / 100,
        totalCount,
      },
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit) || 1,
      },
    });
  } catch (error: any) {
    console.error("Invoices list error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to view financial records", "FORBIDDEN", 403);
    }
    return apiError("Failed to fetch invoices", "SERVER_ERROR", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const body = await req.json().catch(() => null);
    const parsed = CreateInvoiceSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        "Invalid invoice parameters",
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
      discountType,
      discountValue,
      taxRate,
      paidAmount,
      paymentMethod,
      notes,
    } = parsed.data;

    // 1. Validate Appointment if provided (Business Rule: Validate appointment status & prevent duplicates)
    let appointmentDoc: any = null;
    if (appointmentId) {
      appointmentDoc = await Appointment.findById(appointmentId);
      if (!appointmentDoc) {
        return apiError("Referenced appointment does not exist", "APPOINTMENT_NOT_FOUND", 404);
      }

      if (appointmentDoc.status === "CANCELLED") {
        return apiError(
          "Cannot generate invoice for a cancelled appointment",
          "INVALID_APPOINTMENT_STATUS",
          400
        );
      }

      // Check duplicate invoice for this appointment
      const existingInvoice = await Invoice.findOne({
        appointmentId,
        paymentStatus: { $ne: "REFUNDED" },
      });

      if (existingInvoice) {
        return apiError(
          `An invoice (#${existingInvoice.invoiceNumber}) has already been generated for this appointment. Duplicate invoices are prevented.`,
          "DUPLICATE_INVOICE",
          409,
          { existingInvoiceId: existingInvoice._id.toString(), invoiceNumber: existingInvoice.invoiceNumber }
        );
      }
    }

    // 2. Resolve Customer Record
    let resolvedCustomerId = customerId;
    if (!resolvedCustomerId) {
      if (appointmentDoc && appointmentDoc.customerId) {
        resolvedCustomerId = appointmentDoc.customerId.toString();
      } else if (customerName && customerPhone) {
        const normalized = normalizePhone(customerPhone);
        let cust = await Customer.findOne({ phone: normalized });
        if (!cust) {
          cust = await Customer.create({
            name: customerName.trim(),
            phone: normalized,
            tags: ["Walk-In Client"],
            totalVisits: 0,
            totalSpend: 0,
          });
        }
        resolvedCustomerId = cust._id.toString();
      } else {
        return apiError(
          "Customer selection or name with 10-digit phone number is required",
          "CUSTOMER_REQUIRED",
          400
        );
      }
    }

    // 3. Optional OTP-Verified Membership Discount Redemption
    let effectiveDiscountType = discountType;
    let effectiveDiscountValue = discountValue;
    let membershipDiscountAmount = 0;
    let membershipRedemptionId: string | undefined;

    if (parsed.data.membershipId) {
      if (!parsed.data.membershipOtpId || !parsed.data.billingTransactionId) {
        return apiError(
          "Verified WhatsApp OTP (membershipOtpId and billingTransactionId) is required before applying a membership discount.",
          "OTP_VERIFICATION_REQUIRED",
          403
        );
      }

      const { redemption, benefit } = await consumeOtpAndRedeemMembership({
        otpId: parsed.data.membershipOtpId,
        customerId: resolvedCustomerId!,
        membershipId: parsed.data.membershipId,
        billingTransactionId: parsed.data.billingTransactionId,
        items,
        applyFreeServices: parsed.data.applyFreeServices,
        selectedMonthlyBenefitCode: parsed.data.selectedMonthlyBenefitCode,
        notes: "Redeemed via CRM Invoice Creation",
        actorId: (user as any).id || (user as any).userId || "STAFF",
        actorName: user.name || user.email,
      });

      membershipDiscountAmount = benefit.discountAmount;
      membershipRedemptionId = redemption._id.toString();
      effectiveDiscountType = "FLAT";
      effectiveDiscountValue = membershipDiscountAmount;
    }

    // 4. Server-side integer-paise financial calculations (Business Rule: Precision money, avoid floats)
    const financials = calculateInvoiceFinancials(
      items,
      effectiveDiscountType,
      effectiveDiscountValue,
      taxRate,
      paidAmount
    );

    // Format item snapshots with exact line totals
    const itemSnapshots = items.map((it) => {
      const lineAmt = Math.round(it.quantity * it.unitPrice * 100) / 100;
      return {
        description: it.description.trim(),
        serviceId: it.serviceId || undefined,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        amount: lineAmt,
      };
    });

    // 4. Concurrency-Safe Sequential Invoice Numbering
    const invoiceNumber = await getNextInvoiceNumber();

    // 5. Payment Entry
    const paymentsList = [];
    if (financials.paidAmount > 0 && paymentMethod) {
      paymentsList.push({
        amount: financials.paidAmount,
        method: paymentMethod,
        note: "Initial payment upon invoice creation",
        recordedAt: new Date(),
        recordedBy: user.name || user.email,
      });
    }

    const paidAt = financials.paymentStatus === "PAID" ? new Date() : undefined;

    // 6. Create Invoice with Audit Log
    const newInvoice = await Invoice.create({
      invoiceNumber,
      customerId: resolvedCustomerId,
      appointmentId: appointmentId || undefined,
      items: itemSnapshots,
      subtotal: financials.subtotal,
      discount: financials.discount,
      discountType: effectiveDiscountType,
      discountValue: effectiveDiscountValue,
      membershipId: parsed.data.membershipId || undefined,
      membershipRedemptionId: membershipRedemptionId || undefined,
      membershipDiscountAmount,
      billingTransactionId: parsed.data.billingTransactionId || undefined,
      taxRate: financials.taxRate,
      taxAmount: financials.taxAmount,
      total: financials.total,
      paidAmount: financials.paidAmount,
      balanceAmount: financials.balanceAmount,
      paymentStatus: financials.paymentStatus,
      paymentMethod: paymentMethod || undefined,
      payments: paymentsList,
      auditLog: [
        {
          action: "INVOICE_CREATED",
          by: user.name || user.email || "System User",
          timestamp: new Date(),
          details: `Invoice created for amount ₹${financials.total} (Initial payment: ₹${financials.paidAmount})${
            membershipDiscountAmount > 0 ? ` — Membership Discount Applied: ₹${membershipDiscountAmount}` : ""
          }`,
        },
      ],
      notes: notes?.trim() || undefined,
      paidAt,
    });

    if (membershipRedemptionId) {
      await MembershipRedemption.updateOne(
        { _id: membershipRedemptionId },
        { $set: { invoiceId: newInvoice._id } }
      ).catch((e) => console.error("Error linking redemption to invoice:", e));
    }

    // 7. Post-Billing State Updates (Atomic customer and appointment updates)
    if (financials.paidAmount > 0) {
      await Customer.updateOne(
        { _id: resolvedCustomerId },
        {
          $inc: { totalSpend: financials.paidAmount },
          $set: { lastVisitAt: new Date() },
        }
      );
    }

    if (appointmentDoc && appointmentDoc.status !== "COMPLETED") {
      appointmentDoc.status = "COMPLETED";
      await appointmentDoc.save();
    }

    // 8. Non-blocking WhatsApp Invoice Receipt Delivery
    if (parsed.data.sendWhatsAppReceipt) {
      Customer.findById(resolvedCustomerId)
        .then((custDoc) => {
          if (!custDoc || !custDoc.phone) return;

          sendWhatsAppTemplateMessage({
            recipientPhone: custDoc.phone,
            templateName: "invoice_receipt",
            customerId: custDoc._id.toString(),
            invoiceId: newInvoice._id.toString(),
            idempotencyKey: `receipt_${newInvoice.invoiceNumber}`,
            parameters: {
              customerName: custDoc.name || "Customer",
              invoiceNumber: newInvoice.invoiceNumber,
              totalAmount: newInvoice.total,
              paymentMode: newInvoice.paymentMethod || "UPI",
              balanceAmount: newInvoice.balanceAmount,
            },
          })
            .then((res) => {
              if (res.success) {
                Invoice.updateOne(
                  { _id: newInvoice._id },
                  { $set: { receiptSentAt: new Date() } }
                ).catch((e) => console.error("Error updating receiptSentAt:", e));
              }
            })
            .catch((e) => console.error("Non-blocking receipt send error:", e));
        })
        .catch((e) => console.error("Error finding customer for receipt WhatsApp:", e));
    }

    return apiSuccess(
      {
        id: newInvoice._id.toString(),
        invoiceNumber: newInvoice.invoiceNumber,
        total: newInvoice.total,
        paidAmount: newInvoice.paidAmount,
        balanceAmount: newInvoice.balanceAmount,
        paymentStatus: newInvoice.paymentStatus,
        message: "Invoice created successfully",
      },
      201
    );
  } catch (error: any) {
    console.error("Create invoice error:", error);
    if (error instanceof MembershipHttpError) {
      return apiError(error.message, error.code, error.status, error.details);
    }
    if (error.code === 11000) {
      return apiError(
        "A duplicate invoice collision occurred. Please retry.",
        "DUPLICATE_COLLISION",
        409
      );
    }
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to issue invoices", "FORBIDDEN", 403);
    }
    return apiError("Failed to issue invoice", "SERVER_ERROR", 500);
  }
}
