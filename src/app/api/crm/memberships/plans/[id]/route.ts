import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db/mongodb";
import { MembershipPlan } from "@/lib/db/models/MembershipPlan";
import { Service } from "@/lib/db/models/Service";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { z } from "zod";

export const dynamic = "force-dynamic";

const UpdatePlanSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).optional(),
  price: z.number().min(0).optional(),
  validityDays: z.number().int().min(1).max(3650).optional(),
  discountType: z.enum(["NONE", "PERCENTAGE", "FLAT"]).optional(),
  discountValue: z.number().min(0).optional(),
  maxDiscountPerVisit: z.number().min(0).nullable().optional(),
  eligibilityMode: z.enum(["ALL", "INCLUDE", "EXCLUDE"]).optional(),
  eligibleServiceIds: z.array(z.string()).optional(),
  excludedServiceIds: z.array(z.string()).optional(),
  freeServices: z
    .array(
      z.object({
        serviceId: z.string().min(1),
        quantity: z.number().int().min(1).max(100),
        period: z.enum(["TOTAL", "MONTHLY"]).default("TOTAL"),
      })
    )
    .optional(),
  monthlyBenefits: z
    .array(
      z.object({
        code: z.string().trim().min(2).max(40),
        title: z.string().trim().min(2).max(120),
        description: z.string().trim().max(300).optional(),
        serviceId: z.string().optional(),
        discountType: z.enum(["FREE", "PERCENTAGE", "FLAT"]).default("FREE"),
        discountValue: z.number().min(0).default(0),
        monthlyLimit: z.number().int().min(1).max(31).default(1),
      })
    )
    .optional(),
  isActive: z.boolean().optional(),
});

export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await requireAuthUser(["OWNER"]);
    const actorId = (user as any).id || (user as any).userId || "OWNER";
    await connectToDatabase();

    const plan = await MembershipPlan.findById(params.id);
    if (!plan) {
      return apiError("Membership plan not found.", "NOT_FOUND", 404);
    }

    const body = await req.json().catch(() => null);
    const parsed = UpdatePlanSchema.safeParse(body);
    if (!parsed.success) {
      return apiError("Invalid membership plan update", "VALIDATION_ERROR", 400, parsed.error.format());
    }

    const d = parsed.data;
    if (d.name !== undefined) plan.name = d.name;
    if (d.description !== undefined) plan.description = d.description;
    if (d.price !== undefined) plan.price = d.price;
    if (d.validityDays !== undefined) plan.validityDays = d.validityDays;
    if (d.discountType !== undefined) plan.discountType = d.discountType;
    if (d.discountValue !== undefined) plan.discountValue = d.discountValue;
    if (d.maxDiscountPerVisit !== undefined) {
      plan.maxDiscountPerVisit = d.maxDiscountPerVisit === null ? undefined : d.maxDiscountPerVisit;
    }
    if (d.eligibilityMode !== undefined) plan.eligibilityMode = d.eligibilityMode;
    if (d.eligibleServiceIds !== undefined) {
      plan.eligibleServiceIds = d.eligibleServiceIds.map((id) => new mongoose.Types.ObjectId(id));
    }
    if (d.excludedServiceIds !== undefined) {
      plan.excludedServiceIds = d.excludedServiceIds.map((id) => new mongoose.Types.ObjectId(id));
    }
    if (d.freeServices !== undefined) {
      const svcs = await Service.find({ _id: { $in: d.freeServices.map((f) => f.serviceId) } })
        .select("_id name")
        .lean();
      const map = new Map(svcs.map((s) => [s._id.toString(), s.name]));
      plan.freeServices = d.freeServices.map((f) => ({
        serviceId: new mongoose.Types.ObjectId(f.serviceId),
        serviceName: map.get(f.serviceId) || "Service",
        quantity: f.quantity,
        period: f.period,
      }));
    }
    if (d.monthlyBenefits !== undefined) {
      plan.monthlyBenefits = d.monthlyBenefits.map((b) => ({
        code: b.code.toUpperCase(),
        title: b.title,
        description: b.description,
        serviceId: b.serviceId ? new mongoose.Types.ObjectId(b.serviceId) : undefined,
        discountType: b.discountType,
        discountValue: b.discountValue,
        monthlyLimit: b.monthlyLimit,
      }));
    }
    if (d.isActive !== undefined) plan.isActive = d.isActive;
    plan.updatedBy = actorId;
    plan.auditLog.push({
      action:
        d.isActive === true
          ? "ACTIVATED"
          : d.isActive === false
            ? "DEACTIVATED"
            : "UPDATED",
      by: actorId,
      timestamp: new Date(),
      details: "Membership plan configuration updated",
    });

    await plan.save();
    return apiSuccess({ plan: { id: plan._id.toString(), isActive: plan.isActive, name: plan.name } });
  } catch (error: any) {
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can update membership plans", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to update membership plan", "BAD_REQUEST", 400);
  }
}
