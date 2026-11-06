import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { normalizePhone } from "@/lib/utils";

interface ImportContactItem {
  name: string;
  phone: string;
  email?: string;
  gender?: string;
  notes?: string;
  tags?: string[];
}

export async function POST(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const body = await req.json().catch(() => null);
    const contacts: ImportContactItem[] = body?.contacts;

    if (!Array.isArray(contacts) || contacts.length === 0) {
      return apiError(
        "Expected 'contacts' array with at least one record to import",
        "BAD_REQUEST",
        400
      );
    }

    if (contacts.length > 5000) {
      return apiError(
        "Import batch exceeds 5,000 records maximum limit",
        "PAYLOAD_TOO_LARGE",
        413
      );
    }

    let processedCount = 0;
    let successCount = 0;
    const errors: Array<{ row: number; phone?: string; error: string }> = [];

    // Chunk array into batches of 500 for optimal MongoDB write performance
    const BATCH_SIZE = 500;
    const validOperations: any[] = [];
    const seenPhonesInBatch = new Set<string>();

    for (let i = 0; i < contacts.length; i++) {
      const item = contacts[i];
      processedCount++;

      if (!item.name || typeof item.name !== "string" || item.name.trim().length === 0) {
        errors.push({
          row: i + 1,
          phone: item.phone,
          error: "Missing or invalid customer name",
        });
        continue;
      }

      if (!item.phone || typeof item.phone !== "string") {
        errors.push({
          row: i + 1,
          error: "Missing phone number",
        });
        continue;
      }

      const normalized = normalizePhone(item.phone);
      if (normalized.length !== 10) {
        errors.push({
          row: i + 1,
          phone: item.phone,
          error: `Phone number '${item.phone}' could not be normalized to a 10-digit mobile number`,
        });
        continue;
      }

      // Avoid duplicate operations for the same phone within this single batch
      if (seenPhonesInBatch.has(normalized)) {
        continue;
      }
      seenPhonesInBatch.add(normalized);

      const updateDoc: any = {
        $setOnInsert: {
          phone: normalized,
          totalVisits: 0,
          totalSpend: 0,
          createdAt: new Date(),
        },
        $set: {
          name: item.name.trim(),
          updatedAt: new Date(),
        },
        $addToSet: {
          tags: { $each: item.tags || ["Imported Contact", "Salon Client"] },
        },
      };

      if (item.email && item.email.includes("@")) {
        updateDoc.$set.email = item.email.trim().toLowerCase();
      }
      if (item.notes) {
        updateDoc.$set.notes = item.notes.trim();
      }
      if (item.gender) {
        const g = item.gender.toUpperCase();
        if (["FEMALE", "MALE", "OTHER"].includes(g)) {
          updateDoc.$set.gender = g;
        }
      }

      validOperations.push({
        updateOne: {
          filter: { phone: normalized },
          update: updateDoc,
          upsert: true,
        },
      });
    }

    // Execute in batches
    for (let i = 0; i < validOperations.length; i += BATCH_SIZE) {
      const batch = validOperations.slice(i, i + BATCH_SIZE);
      const res = await Customer.bulkWrite(batch, { ordered: false });
      successCount += (res.upsertedCount || 0) + (res.modifiedCount || 0) + (res.matchedCount || 0);
    }

    return apiSuccess({
      totalReceived: contacts.length,
      successfullyProcessed: successCount,
      uniqueContactsHandled: validOperations.length,
      errorsCount: errors.length,
      sampleErrors: errors.slice(0, 10), // Return first 10 validation issues for display
      message: `Successfully processed ${successCount} contacts for Tukasa Salon`,
    });
  } catch (error: any) {
    console.error("Bulk contact import error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can perform bulk contact imports", "FORBIDDEN", 403);
    }
    return apiError("Bulk import operation failed", "SERVER_ERROR", 500);
  }
}

