import mongoose from "mongoose";
import { Service } from "../lib/db/models/Service";
import { prepareSeedTargetFromEnv } from "../lib/db/seed-safety";
import { WEBSITE_MENU_SERVICES } from "../lib/salon/website-menu";

export interface SyncMenuSummary {
  created: number;
  updated: number;
  totalCatalogItems: number;
  slugToObjectId: Record<string, string>;
}

/**
 * Idempotently imports/updates all Chembur website menu services into CRM MongoDB
 * keyed by stable `slug`, preserving existing records, appointments, and invoices.
 */
export async function syncWebsiteMenuToDatabase(): Promise<SyncMenuSummary> {
  await Service.syncIndexes();

  let created = 0;
  let updated = 0;
  const slugToObjectId: Record<string, string> = {};

  for (const item of WEBSITE_MENU_SERVICES) {
    const existing = await Service.findOne({ slug: item.slug });

    if (!existing) {
      const createdDoc = await Service.create({
        slug: item.slug,
        name: item.name,
        category: item.category,
        websiteCategoryId: item.websiteCategoryId,
        group: item.group,
        label: item.label,
        durationMinutes: item.durationMinutes,
        bufferTimeMinutes: item.bufferTimeMinutes,
        price: item.price,
        priceFrom: item.priceFrom,
        signature: item.signature,
        itemKind: item.itemKind,
        isActive: item.isActive,
      });
      created++;
      slugToObjectId[item.slug] = createdDoc._id.toString();
    } else {
      existing.name = item.name;
      existing.category = item.category;
      existing.websiteCategoryId = item.websiteCategoryId;
      existing.group = item.group;
      existing.label = item.label;
      existing.durationMinutes = item.durationMinutes;
      existing.bufferTimeMinutes = item.bufferTimeMinutes;
      existing.price = item.price;
      existing.priceFrom = item.priceFrom;
      existing.signature = item.signature;
      existing.itemKind = item.itemKind;
      existing.isActive = item.isActive;
      await existing.save();
      updated++;
      slugToObjectId[item.slug] = existing._id.toString();
    }
  }

  return {
    created,
    updated,
    totalCatalogItems: WEBSITE_MENU_SERVICES.length,
    slugToObjectId,
  };
}

async function runCli() {
  const target = prepareSeedTargetFromEnv();
  console.log(
    `Connecting to MongoDB (${target.isLocalhost ? "localhost" : target.host}, db: ${target.dbName}) for idempotent website menu sync...`
  );
  await mongoose.connect(target.uri, {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
  });

  try {
    const summary = await syncWebsiteMenuToDatabase();
    console.log(
      `✅ Sync complete: ${summary.created} created, ${summary.updated} updated (total ${summary.totalCatalogItems} menu services).`
    );
  } finally {
    await mongoose.disconnect();
  }
}

const isDirectExecution =
  typeof process !== "undefined" &&
  process.argv[1]?.replace(/\\/g, "/").endsWith("sync-website-menu.ts");

if (isDirectExecution) {
  runCli().catch((err) => {
    console.error("❌ Website menu sync failed:", err?.message || err);
    process.exit(1);
  });
}
