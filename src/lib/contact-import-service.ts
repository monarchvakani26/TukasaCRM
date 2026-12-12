import { Customer, ICustomerDocument } from "@/lib/db/models/Customer";
import { upsertCustomerConsentRecord } from "@/lib/db/models/CustomerConsent";
import {
  ContactImport,
  ContactImportFormat,
  ContactImportMergeStrategy,
  ContactImportSourceType,
  IContactImportConflict,
} from "@/lib/db/models/ContactImport";
import { parseCsvText, mapHeaderToStandardField, normalizeAndValidateEmail } from "@/lib/csv-parser";
import { parseVcfText } from "@/lib/vcf-parser";
import { normalizePhone } from "@/lib/utils";
import { CustomerStatus, WhatsAppConsentSource, WhatsAppConsentStatus } from "@/types/models";

export const MAX_IMPORT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_ROWS = 5000;
const BATCH_SIZE = 500;

export interface NormalizedImportItem {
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

export interface ProcessContactImportInput {
  action: "preview" | "commit";
  format: ContactImportFormat;
  fileName?: string;
  sourceType?: ContactImportSourceType;
  duplicatePolicy: ContactImportMergeStrategy;
  conflictResolutions?: Record<string, "SKIP" | "MERGE_MISSING" | "OVERWRITE">;
  rawText?: string;
  jsonContacts?: any[];
  actorId: string;
  actorName?: string;
}

export class ContactImportHttpError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
    public readonly details?: Record<string, any>
  ) {
    super(message);
  }
}

export function parseBirthday(raw?: string): { day: number; month: number; year?: number } | undefined {
  if (!raw) return undefined;
  const s = raw.trim();

  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1], 10);
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { day, month, year };
    }
  }

  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10);
    const year = parseInt(dmyMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { day, month, year };
    }
  }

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

function buildFieldDiffs(existing: ICustomerDocument, incoming: NormalizedImportItem) {
  const diffs: Array<{ field: string; existingValue?: string; incomingValue?: string }> = [];

  if (incoming.name && existing.name && incoming.name.trim().toLowerCase() !== existing.name.trim().toLowerCase()) {
    diffs.push({ field: "name", existingValue: existing.name, incomingValue: incoming.name });
  }
  if (incoming.email && (existing.email || "") !== incoming.email) {
    diffs.push({ field: "email", existingValue: existing.email || "", incomingValue: incoming.email });
  }
  if (incoming.address && (existing.address || "") !== incoming.address) {
    diffs.push({ field: "address", existingValue: existing.address || "", incomingValue: incoming.address });
  }
  if (incoming.birthday && !existing.birthday?.day) {
    diffs.push({
      field: "birthday",
      existingValue: "",
      incomingValue: `${incoming.birthday.day}/${incoming.birthday.month}${incoming.birthday.year ? `/${incoming.birthday.year}` : ""}`,
    });
  }
  if (incoming.notes && (existing.notes || "") !== incoming.notes) {
    diffs.push({ field: "notes", existingValue: existing.notes || "", incomingValue: incoming.notes });
  }

  return diffs;
}

function parseGender(rawGender?: string): "FEMALE" | "MALE" | "OTHER" | "PREFER_NOT_TO_SAY" | undefined {
  if (!rawGender) return undefined;
  const g = rawGender.toUpperCase().trim();
  if (["FEMALE", "MALE", "OTHER", "PREFER_NOT_TO_SAY"].includes(g)) {
    return g as "FEMALE" | "MALE" | "OTHER" | "PREFER_NOT_TO_SAY";
  }
  if (g === "F") return "FEMALE";
  if (g === "M") return "MALE";
  return undefined;
}

function parseTagList(rawTags?: string): string[] | undefined {
  if (!rawTags) return undefined;
  const clean = rawTags
    .split(/[,|;]|:::/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !t.startsWith("* myContacts"));
  return clean.length > 0 ? Array.from(new Set(clean)) : undefined;
}

export async function processContactImport(input: ProcessContactImportInput) {
  const {
    action,
    format,
    fileName = format === "VCF" ? "contacts.vcf" : "contacts.csv",
    sourceType = format === "VCF" ? "VCARD" : "GENERIC_CSV",
    duplicatePolicy,
    conflictResolutions = {},
    rawText = "",
    jsonContacts,
    actorId,
    actorName,
  } = input;

  const validationErrors: Array<{ row: number; phone?: string; error: string }> = [];
  const validItems: NormalizedImportItem[] = [];
  const intraFileDuplicates: Array<{
    row: number;
    phone: string;
    duplicateOfRow: number;
    firstRow?: number;
    matchedBy: "PHONE" | "EMAIL";
  }> = [];
  const seenPhonesInFile = new Map<string, number>();
  const seenEmailsInFile = new Map<string, number>();

  const validateAndPushItem = (candidate: {
    rowNumber: number;
    name: string;
    rawPhone: string;
    rawEmail?: string;
    gender?: string;
    birthday?: any;
    address?: string;
    notes?: string;
    tags?: string[];
  }) => {
    const cleanName = (candidate.name || "").trim();
    if (!cleanName) {
      validationErrors.push({
        row: candidate.rowNumber,
        phone: candidate.rawPhone,
        error: "Missing customer name",
      });
      return;
    }
    if (cleanName.length > 100) {
      validationErrors.push({
        row: candidate.rowNumber,
        phone: candidate.rawPhone,
        error: "Customer name exceeds 100 characters limit",
      });
      return;
    }

    if (!candidate.rawPhone || !candidate.rawPhone.trim()) {
      validationErrors.push({
        row: candidate.rowNumber,
        error: "Missing phone number",
      });
      return;
    }

    const normalized = normalizePhone(candidate.rawPhone);
    if (!/^\d{10}$/.test(normalized)) {
      validationErrors.push({
        row: candidate.rowNumber,
        phone: candidate.rawPhone,
        error: `Phone number '${candidate.rawPhone}' is invalid. Must normalize to a 10-digit mobile number.`,
      });
      return;
    }

    const emailCheck = normalizeAndValidateEmail(candidate.rawEmail);
    if (!emailCheck.valid) {
      validationErrors.push({
        row: candidate.rowNumber,
        phone: normalized,
        error: `Email address '${candidate.rawEmail}' is not valid.`,
      });
      return;
    }

    if (seenPhonesInFile.has(normalized)) {
      const firstRow = seenPhonesInFile.get(normalized)!;
      intraFileDuplicates.push({
        row: candidate.rowNumber,
        phone: normalized,
        duplicateOfRow: firstRow,
        firstRow,
        matchedBy: "PHONE",
      });
      return;
    }

    if (emailCheck.email && seenEmailsInFile.has(emailCheck.email)) {
      const firstRow = seenEmailsInFile.get(emailCheck.email)!;
      intraFileDuplicates.push({
        row: candidate.rowNumber,
        phone: normalized,
        duplicateOfRow: firstRow,
        firstRow,
        matchedBy: "EMAIL",
      });
      return;
    }

    seenPhonesInFile.set(normalized, candidate.rowNumber);
    if (emailCheck.email) {
      seenEmailsInFile.set(emailCheck.email, candidate.rowNumber);
    }

    validItems.push({
      rowNumber: candidate.rowNumber,
      name: cleanName,
      phone: normalized,
      email: emailCheck.email,
      gender: parseGender(candidate.gender),
      birthday:
        typeof candidate.birthday === "string"
          ? parseBirthday(candidate.birthday)
          : candidate.birthday,
      address: candidate.address?.trim() || undefined,
      notes: candidate.notes?.trim() || undefined,
      tags: candidate.tags,
    });
  };

  if (format === "VCF") {
    let parsedVcf;
    try {
      parsedVcf = parseVcfText(rawText, MAX_IMPORT_ROWS);
    } catch (err: any) {
      if (err.message?.includes("exceeds maximum limit")) {
        throw new ContactImportHttpError(err.message, "PAYLOAD_TOO_LARGE", 413);
      }
      throw new ContactImportHttpError(`VCF parsing error: ${err.message}`, "BAD_REQUEST", 400);
    }

    if (parsedVcf.contacts.length === 0) {
      throw new ContactImportHttpError("VCF file contains no valid vCard contacts", "BAD_REQUEST", 400);
    }

    for (const c of parsedVcf.contacts) {
      // Pick first phone that normalizes to 10 digits if multiple numbers exist
      const bestPhone =
        c.phones.find((p) => /^\d{10}$/.test(normalizePhone(p))) || c.primaryPhone;
      validateAndPushItem({
        rowNumber: c.entryNumber,
        name: c.name,
        rawPhone: bestPhone,
        rawEmail: c.email,
        birthday: c.birthday,
        address: c.address,
        notes: c.notes,
        tags: c.tags,
      });
    }
  } else if (format === "CSV" && rawText) {
    let parsedCsv;
    try {
      parsedCsv = parseCsvText(rawText, MAX_IMPORT_ROWS);
    } catch (err: any) {
      if (err.message?.includes("exceeds maximum limit")) {
        throw new ContactImportHttpError(err.message, "PAYLOAD_TOO_LARGE", 413);
      }
      throw new ContactImportHttpError(`CSV parsing error: ${err.message}`, "BAD_REQUEST", 400);
    }

    if (parsedCsv.rows.length === 0) {
      throw new ContactImportHttpError("CSV file contains no data rows", "BAD_REQUEST", 400);
    }

    const headerMap: Record<string, string> = {};
    for (const h of parsedCsv.headers) {
      const std = mapHeaderToStandardField(h);
      if (std && !headerMap[std]) headerMap[std] = h;
    }

    const hasNameSource = Boolean(headerMap.name || headerMap.firstName || headerMap.lastName);
    if (!hasNameSource || !headerMap.phone) {
      throw new ContactImportHttpError(
        "CSV file must include required headers: 'name' (or First/Last Name) and 'phone'",
        "INVALID_CSV_HEADERS",
        400,
        {
          foundHeaders: parsedCsv.headers,
          missing: [!hasNameSource && "name", !headerMap.phone && "phone"].filter(Boolean),
        }
      );
    }

    for (const r of parsedCsv.rows) {
      const fullName = headerMap.name
        ? r.raw[headerMap.name] || ""
        : `${headerMap.firstName ? r.raw[headerMap.firstName] || "" : ""} ${
            headerMap.lastName ? r.raw[headerMap.lastName] || "" : ""
          }`.trim();

      validateAndPushItem({
        rowNumber: r.rowNumber,
        name: fullName,
        rawPhone: r.raw[headerMap.phone] || "",
        rawEmail: headerMap.email ? r.raw[headerMap.email] : undefined,
        gender: headerMap.gender ? r.raw[headerMap.gender] : undefined,
        birthday: headerMap.birthday ? r.raw[headerMap.birthday] : undefined,
        address: headerMap.address ? r.raw[headerMap.address] : undefined,
        notes: headerMap.notes ? r.raw[headerMap.notes] : undefined,
        tags: headerMap.tags ? parseTagList(r.raw[headerMap.tags]) : undefined,
      });
    }
  } else if (Array.isArray(jsonContacts)) {
    if (jsonContacts.length > MAX_IMPORT_ROWS) {
      throw new ContactImportHttpError(
        `Contacts batch exceeds maximum limit of ${MAX_IMPORT_ROWS.toLocaleString()} records`,
        "PAYLOAD_TOO_LARGE",
        413
      );
    }

    for (let i = 0; i < jsonContacts.length; i++) {
      const item = jsonContacts[i];
      validateAndPushItem({
        rowNumber: i + 1,
        name: item.name,
        rawPhone: item.phone,
        rawEmail: item.email,
        gender: item.gender,
        birthday: item.birthday,
        address: item.address,
        notes: item.notes,
        tags: Array.isArray(item.tags) ? item.tags : undefined,
      });
    }
  }

  // Database duplicate & conflict detection (phone OR email)
  const validPhones = validItems.map((v) => v.phone);
  const validEmails = validItems.map((v) => v.email).filter((e): e is string => Boolean(e));

  const existingCustomers = await Customer.find({
    $or: [
      { phone: { $in: validPhones } },
      ...(validEmails.length > 0 ? [{ email: { $in: validEmails } }] : []),
    ],
  }).select("phone name email gender birthday address notes tags whatsappConsent emailConsent");

  const existingByPhone = new Map<string, ICustomerDocument>();
  const existingByEmail = new Map<string, ICustomerDocument>();
  for (const ec of existingCustomers) {
    existingByPhone.set(ec.phone, ec);
    if (ec.email) {
      existingByEmail.set(ec.email.toLowerCase(), ec);
    }
  }

  const newContactsToInsert: NormalizedImportItem[] = [];
  const conflicts: IContactImportConflict[] = [];
  const actionsForExisting: Array<{
    item: NormalizedImportItem;
    existing: ICustomerDocument;
    resolution: "SKIP" | "MERGE_MISSING" | "UPDATE";
  }> = [];

  for (const item of validItems) {
    const phoneMatch = existingByPhone.get(item.phone);
    const emailMatch = !phoneMatch && item.email ? existingByEmail.get(item.email.toLowerCase()) : undefined;
    const matched = phoneMatch || emailMatch;

    if (!matched) {
      newContactsToInsert.push(item);
      continue;
    }

    const matchedBy: "PHONE" | "EMAIL" = phoneMatch ? "PHONE" : "EMAIL";
    const diffFields = buildFieldDiffs(matched, item);

    // Email match with a DIFFERENT phone cannot overwrite primary phone automatically -> always flag as conflict (SKIP unless reviewed)
    const perItemOverride = conflictResolutions[item.phone];
    const effectiveResolution: "SKIP" | "MERGE_MISSING" | "UPDATE" =
      matchedBy === "EMAIL"
        ? "SKIP"
        : perItemOverride === "OVERWRITE"
          ? "UPDATE"
          : perItemOverride === "MERGE_MISSING"
            ? "MERGE_MISSING"
            : perItemOverride === "SKIP"
              ? "SKIP"
              : duplicatePolicy;

    if (diffFields.length > 0 || matchedBy === "EMAIL") {
      conflicts.push({
        rowNumber: item.rowNumber,
        phone: item.phone,
        customerId: matched._id.toString(),
        existingName: matched.name,
        incomingName: item.name,
        matchedBy,
        diffFields,
        resolution:
          effectiveResolution === "UPDATE"
            ? "OVERWRITE"
            : effectiveResolution === "MERGE_MISSING"
              ? "MERGE_MISSING"
              : "SKIP",
      });
    }

    actionsForExisting.push({
      item,
      existing: matched,
      resolution: effectiveResolution,
    });
  }

  const toMergeCount = actionsForExisting.filter((a) => a.resolution === "MERGE_MISSING").length;
  const toUpdateCount = actionsForExisting.filter((a) => a.resolution === "UPDATE").length;
  const toSkipCount = actionsForExisting.filter((a) => a.resolution === "SKIP").length;

  // Preview Mode: Zero writes to Customer collection
  if (action === "preview") {
    return {
      mode: "preview" as const,
      format,
      fileName,
      sourceType,
      duplicatePolicy,
      totalRows: validItems.length + validationErrors.length + intraFileDuplicates.length,
      validRows: validItems.length,
      invalidRows: validationErrors.length,
      intraFileDuplicatesCount: intraFileDuplicates.length,
      existingDbDuplicatesCount: actionsForExisting.length,
      conflictCount: conflicts.length,
      newContactsCount: newContactsToInsert.length,
      existingContactsToMergeCount: toMergeCount,
      existingContactsToUpdateCount: toUpdateCount + toMergeCount,
      existingContactsSkippedCount: toSkipCount,
      consentBreakdown: {
        whatsappDefault: "UNKNOWN",
        emailDefault: "UNKNOWN",
        pending: newContactsToInsert.length,
        consentedFromImport: 0,
      },
      conflicts: conflicts.slice(0, 50),
      sampleErrors: validationErrors.slice(0, 20),
      sampleIntraFileDuplicates: intraFileDuplicates.slice(0, 10),
      sampleValidContacts: validItems.slice(0, 5).map((v) => ({
        name: v.name,
        phone: v.phone,
        email: v.email,
        status: existingByPhone.has(v.phone) || (v.email && existingByEmail.has(v.email))
          ? "EXISTING_IN_DB"
          : "NEW",
      })),
      message: `Dry-run preview complete: ${newContactsToInsert.length} new contacts, ${actionsForExisting.length} existing matches (${conflicts.length} with field conflicts), ${validationErrors.length} invalid rows.`,
    };
  }

  // Commit Mode
  let insertedCount = 0;
  let mergedCount = 0;
  let updatedCount = 0;
  const writeErrors: string[] = [];

  // 1. Insert new contacts with strict UNKNOWN / PENDING non-consented defaults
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
              whatsappConsent: "PENDING" as WhatsAppConsentStatus,
              whatsappConsentSource: "IMPORT" as WhatsAppConsentSource,
              whatsappConsentUpdatedAt: new Date(),
              emailConsent: "UNKNOWN" as const,
              emailConsentSource: "IMPORT" as WhatsAppConsentSource,
              emailConsentUpdatedAt: new Date(),
              totalVisits: 0,
              totalSpend: 0,
            },
          },
          upsert: true,
        },
      }));

      try {
        const res = await Customer.bulkWrite(operations, { ordered: false });
        insertedCount += res.upsertedCount || res.insertedCount || 0;
      } catch (bulkErr: any) {
        if (bulkErr.result?.upsertedCount || bulkErr.result?.insertedCount) {
          insertedCount += bulkErr.result.upsertedCount || bulkErr.result.insertedCount || 0;
        }
        const errList: any[] = bulkErr.writeErrors || bulkErr.result?.writeErrors || [];
        for (const ne of errList.filter((e: any) => e.code !== 11000)) {
          writeErrors.push(ne.errmsg || ne.message || "Bulk write error");
        }
      }
    }

    // Create normalized CustomerConsent records for newly inserted contacts
    const insertedCustomers = await Customer.find({
      phone: { $in: newContactsToInsert.map((c) => c.phone) },
    })
      .select("_id phone email whatsappConsent emailConsent")
      .lean();

    for (const c of insertedCustomers) {
      await upsertCustomerConsentRecord({
        customerId: c._id,
        phone: c.phone,
        email: c.email,
        whatsappStatus: c.whatsappConsent,
        whatsappSource: "IMPORT",
        emailStatus: c.emailConsent || "UNKNOWN",
        emailSource: "IMPORT",
        updatedBy: actorId,
      });
    }
  }

  // 2. Apply MERGE_MISSING (safe non-destructive merge) or UPDATE (explicit overwrite non-consent fields)
  for (const act of actionsForExisting) {
    if (act.resolution === "SKIP") continue;
    const { item, existing } = act;

    if (act.resolution === "MERGE_MISSING") {
      const setMissing: Record<string, any> = {};
      if (!existing.email && item.email) setMissing.email = item.email;
      if ((!existing.gender || existing.gender === "PREFER_NOT_TO_SAY") && item.gender) {
        setMissing.gender = item.gender;
      }
      if (!existing.birthday?.day && item.birthday) setMissing.birthday = item.birthday;
      if (!existing.address && item.address) setMissing.address = item.address;
      if (!existing.notes && item.notes) setMissing.notes = item.notes;

      const updateDoc: Record<string, any> = {};
      if (Object.keys(setMissing).length > 0) updateDoc.$set = setMissing;
      if (item.tags && item.tags.length > 0) updateDoc.$addToSet = { tags: { $each: item.tags } };

      if (Object.keys(updateDoc).length > 0) {
        try {
          await Customer.updateOne({ _id: existing._id }, updateDoc);
          mergedCount++;
        } catch (err: any) {
          writeErrors.push(err?.message || `Merge error for ${item.phone}`);
        }
      }
    } else if (act.resolution === "UPDATE") {
      const setFields: Record<string, any> = {};
      if (item.name) setFields.name = item.name;
      if (item.email) setFields.email = item.email;
      if (item.gender) setFields.gender = item.gender;
      if (item.birthday) setFields.birthday = item.birthday;
      if (item.address) setFields.address = item.address;
      if (item.notes) setFields.notes = item.notes;

      const updateDoc: Record<string, any> = {};
      if (Object.keys(setFields).length > 0) updateDoc.$set = setFields;
      if (item.tags && item.tags.length > 0) updateDoc.$addToSet = { tags: { $each: item.tags } };

      if (Object.keys(updateDoc).length > 0) {
        try {
          await Customer.updateOne({ _id: existing._id }, updateDoc);
          updatedCount++;
        } catch (err: any) {
          writeErrors.push(err?.message || `Update error for ${item.phone}`);
        }
      }
    }
  }

  // Record audit entry in `contact_imports`
  const importRecord = await ContactImport.create({
    fileName,
    format,
    sourceType,
    status: "COMPLETED",
    mergeStrategy: duplicatePolicy,
    totalRows: validItems.length + validationErrors.length + intraFileDuplicates.length,
    validRows: validItems.length,
    invalidRows: validationErrors.length,
    intraFileDuplicatesCount: intraFileDuplicates.length,
    existingDbDuplicatesCount: actionsForExisting.length,
    conflictCount: conflicts.length,
    insertedCount,
    mergedCount,
    updatedCount: updatedCount + mergedCount,
    skippedCount: toSkipCount,
    writeErrorsCount: writeErrors.length,
    defaultWhatsappConsent: "UNKNOWN",
    defaultEmailConsent: "UNKNOWN",
    conflicts: conflicts.slice(0, 50),
    sampleErrors: validationErrors.slice(0, 20),
    importedBy: actorId,
    importedByName: actorName,
    confirmedAt: new Date(),
  });

  return {
    mode: "commit" as const,
    importId: importRecord._id.toString(),
    format,
    fileName,
    duplicatePolicy,
    totalReceivedRows: validItems.length + validationErrors.length + intraFileDuplicates.length,
    validRows: validItems.length,
    invalidRows: validationErrors.length,
    intraFileDuplicatesCount: intraFileDuplicates.length,
    existingDbDuplicatesCount: actionsForExisting.length,
    conflictCount: conflicts.length,
    insertedCount,
    mergedCount,
    updatedCount: updatedCount + mergedCount,
    skippedCount: toSkipCount,
    writeErrorsCount: writeErrors.length,
    sampleWriteErrors: writeErrors.slice(0, 5),
    sampleErrors: validationErrors.slice(0, 10),
    message: `Import completed: ${insertedCount} new contacts inserted with UNKNOWN/PENDING marketing consent, ${updatedCount + mergedCount} updated/merged, ${toSkipCount} skipped.`,
  };
}
