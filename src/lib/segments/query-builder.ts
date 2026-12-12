import mongoose from "mongoose";
import { IAudienceFilter } from "@/types/models";
import { Customer } from "@/lib/db/models/Customer";
import { CustomerMembership } from "@/lib/db/models/CustomerMembership";
import { Appointment } from "@/lib/db/models/Appointment";

export interface SegmentationBreakdown {
  totalMatching: number;
  eligibleConsented: number;
  excludedPending: number;
  excludedOptedOut: number;
  excludedOnCooldown: number;
  excludedLegacyOrUnknown: number;
  excludedInvalidPhone?: number;
  netDispatchable: number;
}

const ALLOWED_AUDIENCE_MODES = [
  "ALL_ELIGIBLE",
  "ACTIVE_MEMBERS",
  "EXPIRING_MEMBERS",
  "CUSTOM",
] as const;

const ALLOWED_RECENCY = [
  "ALL",
  "LAST_30_DAYS",
  "INACTIVE_30",
  "INACTIVE_45",
  "INACTIVE_60",
  "INACTIVE_90",
] as const;

const ALLOWED_GENDERS = ["FEMALE", "MALE", "OTHER", "PREFER_NOT_TO_SAY"] as const;

const ALLOWED_SERVICE_CATEGORIES = [
  "HAIRCUT",
  "HAIR_COLOR",
  "HAIR_SPA",
  "FACIAL_SKINCARE",
  "NAILS",
  "MAKEUP_BRIDAL",
  "MASSAGE_BODY",
  "WAXING_THREADING",
  "OTHER",
] as const;

/**
 * Validates and sanitizes raw audience filter input, strictly rejecting arbitrary MongoDB operators.
 */
export function validateAndSanitizeAudienceFilter(input: any): IAudienceFilter {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { recency: "ALL" };
  }

  // Security Check: Strictly reject any key containing '$' or '.' to prevent NoSQL operator injection
  for (const key of Object.keys(input)) {
    if (key.includes("$") || key.includes(".")) {
      throw new Error(`Invalid filter key '${key}': MongoDB operator keys are prohibited.`);
    }
  }

  const sanitized: IAudienceFilter = {};

  // 1. Recency
  if (input.recency !== undefined) {
    if (typeof input.recency !== "string" || !ALLOWED_RECENCY.includes(input.recency as any)) {
      throw new Error(
        `Invalid recency filter. Allowed values: ${ALLOWED_RECENCY.join(", ")}`
      );
    }
    sanitized.recency = input.recency as any;
  } else {
    sanitized.recency = "ALL";
  }

  // 2. Visits
  if (input.minVisits !== undefined && input.minVisits !== null && input.minVisits !== "") {
    const n = Number(input.minVisits);
    if (!Number.isInteger(n) || n < 0) {
      throw new Error("minVisits must be a non-negative integer");
    }
    sanitized.minVisits = n;
  }

  if (input.maxVisits !== undefined && input.maxVisits !== null && input.maxVisits !== "") {
    const n = Number(input.maxVisits);
    if (!Number.isInteger(n) || n < 0) {
      throw new Error("maxVisits must be a non-negative integer");
    }
    sanitized.maxVisits = n;
  }

  if (
    sanitized.minVisits !== undefined &&
    sanitized.maxVisits !== undefined &&
    sanitized.minVisits > sanitized.maxVisits
  ) {
    throw new Error("minVisits cannot be greater than maxVisits");
  }

  // 3. Spend
  if (input.minSpend !== undefined && input.minSpend !== null && input.minSpend !== "") {
    const n = Number(input.minSpend);
    if (isNaN(n) || n < 0) {
      throw new Error("minSpend must be a non-negative number");
    }
    sanitized.minSpend = n;
  }

  if (input.maxSpend !== undefined && input.maxSpend !== null && input.maxSpend !== "") {
    const n = Number(input.maxSpend);
    if (isNaN(n) || n < 0) {
      throw new Error("maxSpend must be a non-negative number");
    }
    sanitized.maxSpend = n;
  }

  if (
    sanitized.minSpend !== undefined &&
    sanitized.maxSpend !== undefined &&
    sanitized.minSpend > sanitized.maxSpend
  ) {
    throw new Error("minSpend cannot be greater than maxSpend");
  }

  // 4. Service Categories
  if (input.serviceCategories !== undefined && input.serviceCategories !== null) {
    if (!Array.isArray(input.serviceCategories)) {
      throw new Error("serviceCategories must be an array of service category strings");
    }
    const cleanCategories: string[] = [];
    for (const cat of input.serviceCategories) {
      if (typeof cat !== "string") {
        throw new Error("Each service category must be a string");
      }
      const c = cat.toUpperCase().trim();
      if (!ALLOWED_SERVICE_CATEGORIES.includes(c as any)) {
        throw new Error(`Invalid service category '${cat}'. Allowed: ${ALLOWED_SERVICE_CATEGORIES.join(", ")}`);
      }
      cleanCategories.push(c);
    }
    if (cleanCategories.length > 0) {
      sanitized.serviceCategories = cleanCategories;
    }
  }

  // 5. Birthday Month
  if (input.birthdayMonth !== undefined && input.birthdayMonth !== null && input.birthdayMonth !== "") {
    const m = Number(input.birthdayMonth);
    if (!Number.isInteger(m) || m < 1 || m > 12) {
      throw new Error("birthdayMonth must be an integer between 1 and 12");
    }
    sanitized.birthdayMonth = m;
  }

  // 6. Gender
  if (input.gender !== undefined && input.gender !== null && input.gender !== "") {
    if (typeof input.gender !== "string" || !ALLOWED_GENDERS.includes(input.gender.toUpperCase() as any)) {
      throw new Error(`Invalid gender filter. Allowed: ${ALLOWED_GENDERS.join(", ")}`);
    }
    sanitized.gender = input.gender.toUpperCase();
  }

  // 7. Tags
  if (input.tags !== undefined && input.tags !== null) {
    if (!Array.isArray(input.tags)) {
      throw new Error("tags must be an array of strings");
    }
    const cleanTags = input.tags
      .filter((t: any) => typeof t === "string" && t.trim().length > 0)
      .map((t: string) => t.trim().slice(0, 50));
    if (cleanTags.length > 0) {
      sanitized.tags = cleanTags;
    }
  }

  // 8. Extended Audience Mode, Membership Plans, Expiring Window, Last Visit Days & Service History
  if (input.audienceMode !== undefined && input.audienceMode !== null && input.audienceMode !== "") {
    if (typeof input.audienceMode !== "string" || !ALLOWED_AUDIENCE_MODES.includes(input.audienceMode as any)) {
      throw new Error(`Invalid audienceMode. Allowed: ${ALLOWED_AUDIENCE_MODES.join(", ")}`);
    }
    sanitized.audienceMode = input.audienceMode as any;
  }

  if (input.membershipPlanIds !== undefined && input.membershipPlanIds !== null) {
    if (!Array.isArray(input.membershipPlanIds)) {
      throw new Error("membershipPlanIds must be an array of plan IDs");
    }
    const validIds = input.membershipPlanIds
      .filter((id: any) => typeof id === "string" && mongoose.Types.ObjectId.isValid(id))
      .map((id: string) => id.trim());
    if (validIds.length > 0) sanitized.membershipPlanIds = validIds;
  }

  if (input.serviceIds !== undefined && input.serviceIds !== null) {
    if (!Array.isArray(input.serviceIds)) {
      throw new Error("serviceIds must be an array of service IDs");
    }
    const validIds = input.serviceIds
      .filter((id: any) => typeof id === "string" && mongoose.Types.ObjectId.isValid(id))
      .map((id: string) => id.trim());
    if (validIds.length > 0) sanitized.serviceIds = validIds;
  }

  if (input.expiringWithinDays !== undefined && input.expiringWithinDays !== null && input.expiringWithinDays !== "") {
    const d = Number(input.expiringWithinDays);
    if (!Number.isInteger(d) || d < 1 || d > 365) {
      throw new Error("expiringWithinDays must be an integer between 1 and 365");
    }
    sanitized.expiringWithinDays = d;
  }

  if (input.lastVisitWithinDays !== undefined && input.lastVisitWithinDays !== null && input.lastVisitWithinDays !== "") {
    const d = Number(input.lastVisitWithinDays);
    if (!Number.isInteger(d) || d < 1 || d > 3650) {
      throw new Error("lastVisitWithinDays must be an integer between 1 and 3650");
    }
    sanitized.lastVisitWithinDays = d;
  }

  return sanitized;
}

/**
 * Builds safe MongoDB query for base audience criteria.
 */
export function buildBaseAudienceQuery(filter: IAudienceFilter): Record<string, any> {
  const query: Record<string, any> = {};
  const now = new Date();

  // 1. Recency filter
  if (filter.recency && filter.recency !== "ALL") {
    const daysMap: Record<string, number> = {
      LAST_30_DAYS: 30,
      INACTIVE_30: 30,
      INACTIVE_45: 45,
      INACTIVE_60: 60,
      INACTIVE_90: 90,
    };

    const days = daysMap[filter.recency];
    if (days) {
      const thresholdDate = new Date(now.getTime() - days * 86400000);

      if (filter.recency === "LAST_30_DAYS") {
        query.lastVisitAt = { $gte: thresholdDate };
      } else {
        // INACTIVE: customer hasn't visited since thresholdDate or never visited
        query.$or = [
          { lastVisitAt: { $lt: thresholdDate } },
          { lastVisitAt: { $exists: false } },
          { lastVisitAt: null },
        ];
      }
    }
  }

  // 2. Visits filter
  if (filter.minVisits !== undefined || filter.maxVisits !== undefined) {
    query.totalVisits = {};
    if (filter.minVisits !== undefined) query.totalVisits.$gte = filter.minVisits;
    if (filter.maxVisits !== undefined) query.totalVisits.$lte = filter.maxVisits;
  }

  // 3. Spend filter
  if (filter.minSpend !== undefined || filter.maxSpend !== undefined) {
    query.totalSpend = {};
    if (filter.minSpend !== undefined) query.totalSpend.$gte = filter.minSpend;
    if (filter.maxSpend !== undefined) query.totalSpend.$lte = filter.maxSpend;
  }

  // 4. Service categories filter
  if (filter.serviceCategories && filter.serviceCategories.length > 0) {
    query.serviceCategories = { $in: filter.serviceCategories };
  }

  // 5. Birthday month
  if (filter.birthdayMonth !== undefined) {
    query["birthday.month"] = filter.birthdayMonth;
  }

  // 6. Gender
  if (filter.gender) {
    query.gender = filter.gender;
  }

  // 7. Tags
  if (filter.tags && filter.tags.length > 0) {
    query.tags = { $in: filter.tags };
  }

  // 8. Flexible lastVisitWithinDays filter
  if (filter.lastVisitWithinDays) {
    query.lastVisitAt = { $gte: new Date(now.getTime() - filter.lastVisitWithinDays * 86400000) };
  }

  return query;
}

/**
 * Resolves async membership & service-history constraints cleanly on top of synchronous base query.
 */
export async function resolveExtendedAudienceFilterQuery(
  filter: IAudienceFilter
): Promise<Record<string, any>> {
  const baseQuery = buildBaseAudienceQuery(filter);
  const now = new Date();
  let candidateIdSets: Array<Set<string>> = [];

  const needsActiveMembers = filter.audienceMode === "ACTIVE_MEMBERS" || (filter.membershipPlanIds && filter.membershipPlanIds.length > 0 && filter.audienceMode !== "EXPIRING_MEMBERS");
  const needsExpiringMembers = filter.audienceMode === "EXPIRING_MEMBERS";

  if (needsActiveMembers) {
    const memQuery: Record<string, any> = {
      status: "ACTIVE",
      expiryDate: { $gt: now },
    };
    if (filter.membershipPlanIds && filter.membershipPlanIds.length > 0) {
      memQuery.planId = { $in: filter.membershipPlanIds.map((id) => new mongoose.Types.ObjectId(id)) };
    }
    const custIds = await CustomerMembership.distinct("customerId", memQuery);
    candidateIdSets.push(new Set(custIds.map((id: any) => id.toString())));
  }

  if (needsExpiringMembers) {
    const days = filter.expiringWithinDays || 14;
    const cutoff = new Date(now.getTime() + days * 86400000);
    const expQuery: Record<string, any> = {
      status: "ACTIVE",
      expiryDate: { $gt: now, $lte: cutoff },
    };
    if (filter.membershipPlanIds && filter.membershipPlanIds.length > 0) {
      expQuery.planId = { $in: filter.membershipPlanIds.map((id) => new mongoose.Types.ObjectId(id)) };
    }
    const custIds = await CustomerMembership.distinct("customerId", expQuery);
    candidateIdSets.push(new Set(custIds.map((id: any) => id.toString())));
  }

  if (filter.serviceIds && filter.serviceIds.length > 0) {
    const svcObjIds = filter.serviceIds.map((id) => new mongoose.Types.ObjectId(id));
    const custIds = await Appointment.distinct("customerId", {
      status: { $in: ["COMPLETED", "CONFIRMED", "IN_SERVICE"] },
      $or: [{ serviceId: { $in: svcObjIds } }, { "services.serviceId": { $in: svcObjIds } }],
    });
    candidateIdSets.push(new Set(custIds.map((id: any) => id.toString())));
  }

  if (candidateIdSets.length > 0) {
    let intersected = candidateIdSets[0];
    for (let i = 1; i < candidateIdSets.length; i++) {
      const next = candidateIdSets[i];
      intersected = new Set(Array.from(intersected).filter((id) => next.has(id)));
    }
    baseQuery._id = {
      $in: Array.from(intersected).map((id) => new mongoose.Types.ObjectId(id)),
    };
  }

  return baseQuery;
}

/**
 * Computes exact audience segmentation breakdown using an atomic MongoDB aggregation facet.
 */
export async function calculateAudienceBreakdown(
  filter: IAudienceFilter
): Promise<SegmentationBreakdown> {
  const baseQuery = await resolveExtendedAudienceFilterQuery(filter);
  const now = new Date();

  const facetResult = await Customer.aggregate([
    { $match: baseQuery },
    {
      $facet: {
        totalMatching: [{ $count: "count" }],
        consented: [
          { $match: { whatsappConsent: "CONSENTED" } },
          { $count: "count" },
        ],
        pending: [
          { $match: { whatsappConsent: "PENDING" } },
          { $count: "count" },
        ],
        optedOut: [
          { $match: { whatsappConsent: "OPTED_OUT" } },
          { $count: "count" },
        ],
        invalidPhone: [
          {
            $match: {
              whatsappConsent: "CONSENTED",
              phone: { $not: /^\d{10}$/ },
            },
          },
          { $count: "count" },
        ],
        onCooldown: [
          {
            $match: {
              whatsappConsent: "CONSENTED",
              marketingCooldownUntil: { $gt: now },
            },
          },
          { $count: "count" },
        ],
        eligibleConsented: [
          {
            $match: {
              whatsappConsent: "CONSENTED",
              phone: /^\d{10}$/,
              status: { $nin: ["BLOCKED", "INACTIVE"] },
              $or: [
                { marketingCooldownUntil: { $exists: false } },
                { marketingCooldownUntil: null },
                { marketingCooldownUntil: { $lte: now } },
              ],
            },
          },
          { $count: "count" },
        ],
        legacyOrUnknown: [
          {
            $match: {
              $or: [
                { whatsappConsent: { $exists: false } },
                { whatsappConsent: null },
                { whatsappConsent: { $nin: ["CONSENTED", "PENDING", "OPTED_OUT"] } },
              ],
            },
          },
          { $count: "count" },
        ],
      },
    },
  ]);

  const facet = facetResult[0] || {};

  const totalMatching = facet.totalMatching?.[0]?.count || 0;
  const pendingCount = facet.pending?.[0]?.count || 0;
  const optedOutCount = facet.optedOut?.[0]?.count || 0;
  const invalidPhoneCount = facet.invalidPhone?.[0]?.count || 0;
  const onCooldownCount = facet.onCooldown?.[0]?.count || 0;
  const eligibleCount = facet.eligibleConsented?.[0]?.count || 0;
  const legacyCount = facet.legacyOrUnknown?.[0]?.count || 0;

  return {
    totalMatching,
    eligibleConsented: eligibleCount,
    excludedPending: pendingCount,
    excludedOptedOut: optedOutCount,
    excludedOnCooldown: onCooldownCount,
    excludedLegacyOrUnknown: legacyCount,
    excludedInvalidPhone: invalidPhoneCount,
    netDispatchable: eligibleCount,
  };
}

