import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { MembershipPlan } from "@/lib/db/models/MembershipPlan";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getFeatureConfig } from "@/config/features";
import { createMembershipPlan, MembershipHttpError } from "@/lib/memberships/membership-service";
import { z } from "zod";

export const dynamic = "force-dynamic";

const CreatePlanSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(40),
  description: z.string().trim().max(1000).optional(),
  price: z.number().min(0),
  validityDays: z.number().int().min(1).max(3650),
  discountType: z.enum(["NONE", "PERCENTAGE", "FLAT"]).default("PERCENTAGE"),
  discountValue: z.number().min(0).default(0),
  maxDiscountPerVisit: z.number().min(0).optional(),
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
  eligibilityMode: z.enum(["ALL", "INCLUDE", "EXCLUDE"]).default("ALL"),
  eligibleServiceIds: z.array(z.string()).optional(),
  excludedServiceIds: z.array(z.string()).optional(),
  isActive: z.boolean().optional().default(true),
});

export async function GET(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    if (!getFeatureConfig().membershipModuleEnabled) {
      return apiError("Membership module is disabled.", "MODULE_DISABLED", 503);
    }

    await connectToDatabase();
    const { searchParams } = new URL(req.url);
    const activeOnly = searchParams.get("activeOnly") === "true";

    const plans = await MembershipPlan.find(activeOnly ? { isActive: true } : {})
      .sort({ isActive: -1, price: 1, createdAt: -1 })
      .lean();

    return apiSuccess({
      plans: plans.map((p) => ({
        id: p._id.toString(),
        name: p.name,
        code: p.code,
        description: p.description || "",
        price: p.price,
        validityDays: p.validityDays,
        discountType: p.discountType,
        discountValue: p.discountValue,
        maxDiscountPerVisit: p.maxDiscountPerVisit ?? null,
        freeServices: (p.freeServices || []).map((f: any) => ({
          serviceId: f.serviceId?.toString(),
          serviceName: f.serviceName,
          quantity: f.quantity,
          period: f.period,
        })),
        monthlyBenefits: (p.monthlyBenefits || []).map((b: any) => ({
          code: b.code,
          title: b.title,
          description: b.description || "",
          serviceId: b.serviceId?.toString() || null,
          discountType: b.discountType,
          discountValue: b.discountValue,
          monthlyLimit: b.monthlyLimit,
        })),
        eligibilityMode: p.eligibilityMode,
        eligibleServiceIds: (p.eligibleServiceIds || []).map((id: any) => id.toString()),
        excludedServiceIds: (p.excludedServiceIds || []).map((id: any) => id.toString()),
        isActive: p.isActive,
        createdAt: p.createdAt.toISOString(),
      })),
    });
  } catch (error: any) {
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to view membership plans", "FORBIDDEN", 403);
    }
    return apiError("Failed to fetch membership plans", "SERVER_ERROR", 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthUser(["OWNER"]);
    if (!getFeatureConfig().membershipModuleEnabled) {
      return apiError("Membership module is disabled.", "MODULE_DISABLED", 503);
    }

    const body = await req.json().catch(() => null);
    const parsed = CreatePlanSchema.safeParse(body);
    if (!parsed.success) {
      return apiError("Invalid membership plan data", "VALIDATION_ERROR", 400, parsed.error.format());
    }

    const plan = await createMembershipPlan({
      ...parsed.data,
      actorId: (user as any).id || (user as any).userId || "OWNER",
    });

    return apiSuccess(
      {
        plan: {
          id: plan._id.toString(),
          name: plan.name,
          code: plan.code,
          price: plan.price,
          validityDays: plan.validityDays,
          discountType: plan.discountType,
          discountValue: plan.discountValue,
          isActive: plan.isActive,
        },
        message: `Membership plan '${plan.name}' created successfully.`,
      },
      201
    );
  } catch (error: any) {
    if (error instanceof MembershipHttpError) {
      return apiError(error.message, error.code, error.status, error.details);
    }
    if (error.code === 11000) {
      return apiError("A membership plan with this code already exists.", "DUPLICATE_PLAN_CODE", 409);
    }
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can create membership plans", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to create membership plan", "BAD_REQUEST", 400);
  }
}
