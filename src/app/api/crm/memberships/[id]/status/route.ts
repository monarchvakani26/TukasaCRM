import { NextRequest } from "next/server";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import {
  MembershipHttpError,
  renewCustomerMembership,
  transitionMembershipStatus,
} from "@/lib/memberships/membership-service";
import { z } from "zod";

export const dynamic = "force-dynamic";

const ActionSchema = z.object({
  action: z.enum(["RENEW", "SUSPEND", "REACTIVATE", "CANCEL"]),
  amountPaid: z.number().min(0).optional(),
  paymentMethod: z.enum(["UPI", "CASH", "CARD", "ONLINE"]).optional(),
  extraDays: z.number().int().min(1).max(3650).optional(),
  notes: z.string().trim().max(500).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    const body = await req.json().catch(() => null);
    const parsed = ActionSchema.safeParse(body);
    if (!parsed.success) {
      return apiError("Invalid membership action", "VALIDATION_ERROR", 400, parsed.error.format());
    }

    const d = parsed.data;
    const actorId = (user as any).id || (user as any).userId || "STAFF";
    const actorName = user.name || user.email;

    let updated;
    if (d.action === "RENEW") {
      updated = await renewCustomerMembership({
        membershipId: params.id,
        amountPaid: d.amountPaid,
        paymentMethod: d.paymentMethod,
        extraDays: d.extraDays,
        notes: d.notes,
        actorId,
        actorName,
      });
    } else {
      const targetMap = {
        SUSPEND: "SUSPENDED" as const,
        REACTIVATE: "ACTIVE" as const,
        CANCEL: "CANCELLED" as const,
      };
      updated = await transitionMembershipStatus({
        membershipId: params.id,
        targetStatus: targetMap[d.action],
        notes: d.notes,
        actorId,
        actorName,
      });
    }

    return apiSuccess({
      membership: {
        id: updated._id.toString(),
        membershipNumber: updated.membershipNumber,
        status: updated.status,
        expiryDate: updated.expiryDate.toISOString(),
        renewalHistory: updated.renewalHistory,
        statusHistory: updated.statusHistory,
      },
      message: `Membership ${updated.membershipNumber} updated (${updated.status}).`,
    });
  } catch (error: any) {
    if (error instanceof MembershipHttpError) {
      return apiError(error.message, error.code, error.status, error.details);
    }
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized", "FORBIDDEN", 403);
    }
    return apiError(error.message || "Failed to update membership status", "BAD_REQUEST", 400);
  }
}
