import { IAudienceFilter } from "@/types/models";
import { Customer } from "@/lib/db/models/Customer";

export interface SegmentationBreakdown {
  totalMatching: number;
  eligibleConsented: number;
  excludedPending: number;
  excludedOptedOut: number;
  excludedOnCooldown: number;
  excludedLegacyOrUnknown: number;
  netDispatchable: number;
}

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

  return query;
}

/**
 * Computes exact audience segmentation breakdown using an atomic MongoDB aggregation facet.
 */
export async function calculateAudienceBreakdown(
  filter: IAudienceFilter
): Promise<SegmentationBreakdown> {
  const baseQuery = buildBaseAudienceQuery(filter);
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
    netDispatchable: eligibleCount,
  };
}

