import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Customer } from "@/lib/db/models/Customer";
import { CustomerStatus, WhatsAppConsentStatus, WhatsAppConsentSource } from "@/types/models";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { normalizePhone } from "@/lib/utils";
import { parseCsvText, mapHeaderToStandardField } from "@/lib/csv-parser";

const MAX_CSV_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_DATA_ROWS = 5000;
const BATCH_SIZE = 500;

interface NormalizedImportItem {
  rowNumber: number;
  name: string;
  phone: string;
  email?: string;
  gender?: "FEMALE" | "MALE" | "OTHER" | "PREFER_NOT_TO_SAY";
  birthday?: { day: number; month: number; year?: number };
  address?: string;
  notes?: string;
  tags?: string[];
}

/**
 * Parses birthday string (YYYY-MM-DD or DD/MM/YYYY or DD-MM-YYYY)
 */
function parseBirthday(raw: string): { day: number; month: number; year?: number } | undefined {
  if (!raw) return undefined;
  const s = raw.trim();

  // Format 1: YYYY-MM-DD
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { day, month, year };
    }
  }

  // Format 2: DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10);
    const year = parseInt(dmyMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { day, month, year };
    }
  }

  // Format 3: DD/MM or DD-MM
  const dmMatch = s.match(/^(\d{1,2})[-/](\d{1,2})$/);
  if (dmMatch) {
    const day = parseInt(dmMatch[1], 10);
    const month = parseInt(dmMatch[2], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { day, month };
    }
  }

  return undefined;
}

export async function POST(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER"]);
    await connectToDatabase();

    const contentType = req.headers.get("content-type") || "";
    let rawCsvText = "";
    let action: "preview" | "commit" = "preview";
    let duplicatePolicy: "SKIP" | "UPDATE" = "SKIP";
    let jsonContacts: any[] | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData().catch(() => null);
      if (!formData) {
        return apiError("Invalid multipart form-data", "BAD_REQUEST", 400);
      }

      const file = formData.get("file") as File | null;
      if (!file) {
        return apiError("Missing CSV file in form data ('file' field required)", "BAD_REQUEST", 400);
      }

      if (file.size > MAX_CSV_SIZE_BYTES) {
        return apiError(
          `CSV file size (${(file.size / 1024 / 1024).toFixed(1)} MB) exceeds 5 MB maximum limit`,
          "PAYLOAD_TOO_LARGE",
          413
        );
      }

      rawCsvText = await file.text();
      const actionParam = formData.get("action");
      if (actionParam === "commit" || actionParam === "preview") {
        action = actionParam;
      }
      const dupParam = formData.get("duplicatePolicy");
      if (dupParam === "UPDATE" || dupParam === "SKIP") {
        duplicatePolicy = dupParam;
      }
    } else {
      // JSON body
      const rawText = await req.text();
      if (rawText.length > MAX_CSV_SIZE_BYTES) {
        return apiError(
          `Payload size exceeds 5 MB maximum limit`,
          "PAYLOAD_TOO_LARGE",
          413
        );
      }

      let body: any = null;
      try {
        body = JSON.parse(rawText);
      } catch {
        return apiError("Malformed JSON payload", "BAD_REQUEST", 400);
      }

      if (body.action === "commit" || body.action === "preview") {
        action = body.action;
      } else if (body.contacts && Array.isArray(body.contacts)) {
        // Backward compatibility: default to commit if contacts array sent without explicit action
        action = body.dryRun ? "preview" : "commit";
      }

      if (body.duplicatePolicy === "UPDATE" || body.duplicatePolicy === "SKIP") {
        duplicatePolicy = body.duplicatePolicy;
      }

      if (body.csvContent && typeof body.csvContent === "string") {
        rawCsvText = body.csvContent;
      } else if (Array.isArray(body.contacts)) {
        jsonContacts = body.contacts;
      } else {
        return apiError(
          "Expected 'csvContent' string or 'contacts' array in request body",
          "BAD_REQUEST",
          400
        );
      }
    }

    const validationErrors: Array<{ row: number; phone?: string; error: string }> = [];
    const validItems: NormalizedImportItem[] = [];
    const intraFileDuplicates: Array<{ row: number; phone: string; duplicateOfRow: number }> = [];
    const seenPhonesInFile = new Map<string, number>(); // phone -> rowNumber

    // Parse CSV or JSON contacts
    if (rawCsvText) {
      let parsedCsv;
      try {
        parsedCsv = parseCsvText(rawCsvText, MAX_DATA_ROWS);
      } catch (err: any) {
        if (err.message?.includes("exceeds maximum limit")) {
          return apiError(err.message, "PAYLOAD_TOO_LARGE", 413);
        }
        return apiError(`CSV parsing error: ${err.message}`, "BAD_REQUEST", 400);
      }

      if (parsedCsv.rows.length === 0) {
        return apiError("CSV file contains no data rows", "BAD_REQUEST", 400);
      }

      // Check required headers: name & phone
      const headerMap: Record<string, string> = {};
      for (const h of parsedCsv.headers) {
        const std = mapHeaderToStandardField(h);
        if (std) headerMap[std] = h;
      }

      if (!headerMap.name || !headerMap.phone) {
        return apiError(
          "CSV file must include required headers: 'name' and 'phone'",
          "INVALID_CSV_HEADERS",
          400,
          { foundHeaders: parsedCsv.headers, missing: [!headerMap.name && "name", !headerMap.phone && "phone"].filter(Boolean) }
        );
      }

      // Validate each row
      for (const r of parsedCsv.rows) {
        const rawName = r.raw[headerMap.name] || "";
        const rawPhone = r.raw[headerMap.phone] || "";
        const rawEmail = headerMap.email ? r.raw[headerMap.email] : "";
        const rawGender = headerMap.gender ? r.raw[headerMap.gender] : "";
        const rawBirthday = headerMap.birthday ? r.raw[headerMap.birthday] : "";
        const rawAddress = headerMap.address ? r.raw[headerMap.address] : "";
        const rawNotes = headerMap.notes ? r.raw[headerMap.notes] : "";
        const rawTags = headerMap.tags ? r.raw[headerMap.tags] : "";

        // Validate Name
        if (!rawName || rawName.trim().length === 0) {
          validationErrors.push({
            row: r.rowNumber,
            phone: rawPhone,
            error: "Missing customer name",
          });
          continue;
        }

        if (rawName.trim().length > 100) {
          validationErrors.push({
            row: r.rowNumber,
            phone: rawPhone,
            error: "Customer name exceeds 100 characters limit",
          });
          continue;
        }

        // Validate Phone
        if (!rawPhone || rawPhone.trim().length === 0) {
          validationErrors.push({
            row: r.rowNumber,
            error: "Missing phone number",
          });
          continue;
        }

        const normalized = normalizePhone(rawPhone);
        if (normalized.length !== 10) {
          validationErrors.push({
            row: r.rowNumber,
            phone: rawPhone,
            error: `Phone number '${rawPhone}' is invalid. Must be a valid 10-digit Indian mobile number.`,
          });
          continue;
        }

        // Intra-file duplicate detection
        if (seenPhonesInFile.has(normalized)) {
          intraFileDuplicates.push({
            row: r.rowNumber,
            phone: normalized,
            duplicateOfRow: seenPhonesInFile.get(normalized)!,
          });
          continue;
        }
        seenPhonesInFile.set(normalized, r.rowNumber);

        // Optional fields
        let genderEnum: "FEMALE" | "MALE" | "OTHER" | "PREFER_NOT_TO_SAY" | undefined;
        if (rawGender) {
          const g = rawGender.toUpperCase().trim();
          if (["FEMALE", "MALE", "OTHER", "PREFER_NOT_TO_SAY"].includes(g)) {
            genderEnum = g as any;
          }
        }

        let tagsArray: string[] | undefined;
        if (rawTags) {
          tagsArray = rawTags
            .split(/[,|;]/)
            .map((t) => t.trim())
            .filter((t) => t.length > 0);
        }

        validItems.push({
          rowNumber: r.rowNumber,
          name: rawName.trim(),
          phone: normalized,
          email: rawEmail && rawEmail.includes("@") ? rawEmail.trim().toLowerCase() : undefined,
          gender: genderEnum,
          birthday: parseBirthday(rawBirthday),
          address: rawAddress ? rawAddress.trim() : undefined,
          notes: rawNotes ? rawNotes.trim() : undefined,
          tags: tagsArray,
        });
      }
    } else if (jsonContacts) {
      if (jsonContacts.length > MAX_DATA_ROWS) {
        return apiError(
          `Contacts batch exceeds maximum limit of ${MAX_DATA_ROWS.toLocaleString()} records`,
          "PAYLOAD_TOO_LARGE",
          413
        );
      }

      for (let i = 0; i < jsonContacts.length; i++) {
        const item = jsonContacts[i];
        const rowNum = i + 1;

        if (!item.name || typeof item.name !== "string" || item.name.trim().length === 0) {
          validationErrors.push({
            row: rowNum,
            phone: item.phone,
            error: "Missing or invalid customer name",
          });
          continue;
        }

        if (!item.phone || typeof item.phone !== "string") {
          validationErrors.push({
            row: rowNum,
            error: "Missing phone number",
          });
          continue;
        }

        const normalized = normalizePhone(item.phone);
        if (normalized.length !== 10) {
          validationErrors.push({
            row: rowNum,
            phone: item.phone,
            error: `Phone number '${item.phone}' could not be normalized to a 10-digit mobile number`,
          });
          continue;
        }

        if (seenPhonesInFile.has(normalized)) {
          intraFileDuplicates.push({
            row: rowNum,
            phone: normalized,
            duplicateOfRow: seenPhonesInFile.get(normalized)!,
          });
          continue;
        }
        seenPhonesInFile.set(normalized, rowNum);

        validItems.push({
          rowNumber: rowNum,
          name: item.name.trim(),
          phone: normalized,
          email: item.email && item.email.includes("@") ? item.email.trim().toLowerCase() : undefined,
          gender: item.gender,
          birthday: typeof item.birthday === "string" ? parseBirthday(item.birthday) : item.birthday,
          address: item.address?.trim() || undefined,
          notes: item.notes?.trim() || undefined,
          tags: Array.isArray(item.tags) ? item.tags : undefined,
        });
      }
    }

    // Database duplicate detection
    const validPhones = validItems.map((v) => v.phone);
    const existingCustomers = await Customer.find({
      phone: { $in: validPhones },
    }).select("phone name whatsappConsent tags notes email");

    const existingCustomerMap = new Map<string, any>();
    for (const ec of existingCustomers) {
      existingCustomerMap.set(ec.phone, ec);
    }

    const newContactsToInsert: NormalizedImportItem[] = [];
    const existingContactsToUpdate: NormalizedImportItem[] = [];
    const existingContactsSkipped: NormalizedImportItem[] = [];

    for (const item of validItems) {
      const existing = existingCustomerMap.get(item.phone);
      if (existing) {
        if (duplicatePolicy === "UPDATE") {
          existingContactsToUpdate.push(item);
        } else {
          existingContactsSkipped.push(item);
        }
      } else {
        newContactsToInsert.push(item);
      }
    }

    // ------------------------------------------------------------------------
    // PREVIEW MODE (DRY-RUN): ZERO DATABASE WRITES
    // ------------------------------------------------------------------------
    if (action === "preview") {
      return apiSuccess({
        mode: "preview",
        duplicatePolicy,
        totalRows: validItems.length + validationErrors.length + intraFileDuplicates.length,
        validRows: validItems.length,
        invalidRows: validationErrors.length,
        intraFileDuplicatesCount: intraFileDuplicates.length,
        existingDbDuplicatesCount: existingCustomers.length,
        newContactsCount: newContactsToInsert.length,
        existingContactsToUpdateCount: existingContactsToUpdate.length,
        existingContactsSkippedCount: existingContactsSkipped.length,
        consentBreakdown: {
          pending: newContactsToInsert.length, // All newly inserted contacts strictly default to PENDING
          consentedFromImport: 0,              // Never inferred or granted via import!
        },
        sampleErrors: validationErrors.slice(0, 20),
        sampleIntraFileDuplicates: intraFileDuplicates.slice(0, 10),
        sampleValidContacts: validItems.slice(0, 5).map((v) => ({
          name: v.name,
          phone: v.phone,
          email: v.email,
          status: existingCustomerMap.has(v.phone) ? "EXISTING_IN_DB" : "NEW",
        })),
        message: `Dry-run preview complete: ${newContactsToInsert.length} new contacts to insert, ${existingCustomers.length} existing in database (${duplicatePolicy}).`,
      });
    }

    // ------------------------------------------------------------------------
    // COMMIT MODE: PERSIST CHUNKS TO MONGODB
    // ------------------------------------------------------------------------
    let insertedCount = 0;
    let updatedCount = 0;
    const writeErrors: string[] = [];

    // 1. Insert NEW contacts (Idempotent upsert with $setOnInsert)
    if (newContactsToInsert.length > 0) {
      for (let i = 0; i < newContactsToInsert.length; i += BATCH_SIZE) {
        const chunk = newContactsToInsert.slice(i, i + BATCH_SIZE);
        const operations = chunk.map((item) => ({
          updateOne: {
            filter: { phone: item.phone },
            update: {
              $setOnInsert: {
                name: item.name,
                phone: item.phone,
                email: item.email,
                gender: item.gender || "PREFER_NOT_TO_SAY",
                birthday: item.birthday,
                address: item.address,
                notes: item.notes,
                tags: item.tags && item.tags.length > 0 ? item.tags : ["Imported Contact", "Salon Client"],
                status: "ACTIVE" as CustomerStatus,
                // CRITICAL CONSENT ENFORCEMENT: Newly imported contacts ALWAYS default to PENDING
                whatsappConsent: "PENDING" as WhatsAppConsentStatus,
                whatsappConsentSource: "IMPORT" as WhatsAppConsentSource,
                whatsappConsentUpdatedAt: new Date(),
                totalVisits: 0,
                totalSpend: 0,
              },
            },
            upsert: true,
          },
        }));

        try {
          const res = await Customer.bulkWrite(operations, { ordered: false });
          insertedCount += (res.upsertedCount || res.insertedCount || 0);
        } catch (bulkErr: any) {
          if (bulkErr.result?.upsertedCount || bulkErr.result?.insertedCount) {
            insertedCount += (bulkErr.result.upsertedCount || bulkErr.result.insertedCount || 0);
          }

          // Handle concurrent E11000 duplicate key collisions safely
          const errList: any[] = bulkErr.writeErrors || bulkErr.result?.writeErrors || [];
          const nonCollisionErrors = errList.filter((e: any) => e.code !== 11000);

          if (duplicatePolicy === "UPDATE") {
            // If the document was inserted concurrently by another worker, retry updating profile fields
            const collidedIndices = errList
              .filter((e: any) => e.code === 11000)
              .map((e: any) => e.index);
            const collidedItems = collidedIndices
              .map((idx: number) => chunk[idx])
              .filter(Boolean);

            if (collidedItems.length > 0) {
              const retryOps = collidedItems.map((item) => {
                const setFields: any = {};
                if (item.name) setFields.name = item.name;
                if (item.email) setFields.email = item.email;
                if (item.gender) setFields.gender = item.gender;
                if (item.birthday) setFields.birthday = item.birthday;
                if (item.address) setFields.address = item.address;
                if (item.notes) setFields.notes = item.notes;

                const updateDoc: any = { $set: setFields };
                if (item.tags && item.tags.length > 0) {
                  updateDoc.$addToSet = { tags: { $each: item.tags } };
                }

                return {
                  updateOne: {
                    filter: { phone: item.phone },
                    update: updateDoc,
                  },
                };
              });

              try {
                const retryRes = await Customer.bulkWrite(retryOps, { ordered: false });
                updatedCount += (retryRes.modifiedCount !== undefined ? retryRes.modifiedCount : retryRes.matchedCount) || 0;
              } catch (retryErr: any) {
                writeErrors.push(retryErr.message || "Retry update error");
              }
            }
          }

          if (nonCollisionErrors.length > 0) {
            for (const ne of nonCollisionErrors) {
              writeErrors.push(ne.errmsg || ne.message || "Bulk write error");
            }
          } else if (errList.length === 0 && bulkErr.code !== 11000) {
            writeErrors.push(bulkErr.message || "Partial bulk insert error");
          }
        }
      }
    }

    // 2. Update EXISTING contacts (ONLY if duplicatePolicy === "UPDATE")
    if (duplicatePolicy === "UPDATE" && existingContactsToUpdate.length > 0) {
      for (let i = 0; i < existingContactsToUpdate.length; i += BATCH_SIZE) {
        const chunk = existingContactsToUpdate.slice(i, i + BATCH_SIZE);
        const operations = chunk.map((item) => {
          const setFields: any = {};
          if (item.name) setFields.name = item.name;
          if (item.email) setFields.email = item.email;
          if (item.gender) setFields.gender = item.gender;
          if (item.birthday) setFields.birthday = item.birthday;
          if (item.address) setFields.address = item.address;
          if (item.notes) setFields.notes = item.notes;

          const updateDoc: any = { $set: setFields };
          if (item.tags && item.tags.length > 0) {
            updateDoc.$addToSet = { tags: { $each: item.tags } };
          }

          // CRITICAL: NEVER include whatsappConsent or consentEvidence in update!
          // Existing status (whether OPTED_OUT or CONSENTED) is strictly preserved!
          return {
            updateOne: {
              filter: { phone: item.phone },
              update: updateDoc,
            },
          };
        });

        try {
          const res = await Customer.bulkWrite(operations, { ordered: false });
          updatedCount += (res.modifiedCount !== undefined ? res.modifiedCount : res.matchedCount) || 0;
        } catch (bulkErr: any) {
          if (bulkErr.result?.modifiedCount) {
            updatedCount += bulkErr.result.modifiedCount;
          }
          writeErrors.push(bulkErr.message || "Partial bulk update error");
        }
      }
    }

    return apiSuccess({
      mode: "commit",
      duplicatePolicy,
      totalReceivedRows: validItems.length + validationErrors.length + intraFileDuplicates.length,
      validRows: validItems.length,
      invalidRows: validationErrors.length,
      intraFileDuplicatesCount: intraFileDuplicates.length,
      existingDbDuplicatesCount: existingCustomers.length,
      insertedCount,
      updatedCount,
      skippedCount: existingContactsSkipped.length,
      writeErrorsCount: writeErrors.length,
      sampleWriteErrors: writeErrors.slice(0, 5),
      sampleErrors: validationErrors.slice(0, 10),
      message: `Import completed: ${insertedCount} new contacts inserted with PENDING consent, ${updatedCount} updated, ${existingContactsSkipped.length} skipped.`,
    });
  } catch (error: any) {
    console.error("Contact import API error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can perform contact imports", "FORBIDDEN", 403);
    }
    return apiError("Contact import operation failed", "SERVER_ERROR", 500);
  }
}
