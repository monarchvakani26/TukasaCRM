import { NextRequest } from "next/server";
import { connectToDatabase } from "@/lib/db/mongodb";
import { ContactImport, ContactImportFormat, ContactImportMergeStrategy, ContactImportSourceType } from "@/lib/db/models/ContactImport";
import { requireAuthUser } from "@/lib/auth/permissions";
import { apiSuccess, apiError } from "@/lib/api-response";
import { getFeatureConfig } from "@/config/features";
import {
  ContactImportHttpError,
  MAX_IMPORT_SIZE_BYTES,
  processContactImport,
} from "@/lib/contact-import-service";

export const dynamic = "force-dynamic";

function detectFormat(fileName?: string, explicitFormat?: string, hasVcfText?: boolean): ContactImportFormat {
  const f = (explicitFormat || "").toUpperCase().trim();
  if (f === "VCF" || f === "VCARD") return "VCF";
  if (f === "CSV") return "CSV";
  if (fileName && fileName.toLowerCase().endsWith(".vcf")) return "VCF";
  if (hasVcfText) return "VCF";
  return "CSV";
}

function normalizeMergeStrategy(raw?: string | null): ContactImportMergeStrategy {
  if (raw === "MERGE_MISSING" || raw === "MERGE") return "MERGE_MISSING";
  if (raw === "UPDATE" || raw === "OVERWRITE") return "UPDATE";
  return "SKIP";
}

/**
 * GET /api/crm/customers/import
 * Fetch customer contact import history and audit results.
 */
export async function GET(req: NextRequest) {
  try {
    await requireAuthUser(["OWNER", "RECEPTIONIST"]);
    await connectToDatabase();

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get("limit") || "15", 10)));
    const skip = (page - 1) * limit;

    const [imports, totalCount] = await Promise.all([
      ContactImport.find()
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ContactImport.countDocuments(),
    ]);

    return apiSuccess({
      imports: imports.map((imp) => ({
        id: imp._id.toString(),
        fileName: imp.fileName,
        format: imp.format,
        sourceType: imp.sourceType,
        status: imp.status,
        mergeStrategy: imp.mergeStrategy,
        totalRows: imp.totalRows,
        validRows: imp.validRows,
        invalidRows: imp.invalidRows,
        intraFileDuplicatesCount: imp.intraFileDuplicatesCount,
        existingDbDuplicatesCount: imp.existingDbDuplicatesCount,
        conflictCount: imp.conflictCount,
        insertedCount: imp.insertedCount,
        mergedCount: imp.mergedCount,
        updatedCount: imp.updatedCount,
        skippedCount: imp.skippedCount,
        writeErrorsCount: imp.writeErrorsCount,
        defaultWhatsappConsent: imp.defaultWhatsappConsent,
        defaultEmailConsent: imp.defaultEmailConsent,
        importedByName: imp.importedByName || "Owner",
        confirmedAt: imp.confirmedAt ? imp.confirmedAt.toISOString() : null,
        createdAt: imp.createdAt.toISOString(),
      })),
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit) || 1,
      },
    });
  } catch (error: any) {
    console.error("Contact import history error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Unauthorized to view import history", "FORBIDDEN", 403);
    }
    return apiError("Failed to fetch import history", "SERVER_ERROR", 500);
  }
}

/**
 * POST /api/crm/customers/import
 * Supports CSV and VCF preview + confirmed commit with conflict review and safe merging.
 */
export async function POST(req: NextRequest) {
  try {
    const authUser = await requireAuthUser(["OWNER"]);
    const features = getFeatureConfig();
    if (!features.contactImportEnabled) {
      return apiError(
        "Contact import module is currently disabled by configuration.",
        "MODULE_DISABLED",
        503
      );
    }

    await connectToDatabase();

    const contentType = req.headers.get("content-type") || "";
    let rawText = "";
    let fileName = "contacts.csv";
    let format: ContactImportFormat = "CSV";
    let sourceType: ContactImportSourceType = "GENERIC_CSV";
    let action: "preview" | "commit" = "preview";
    let duplicatePolicy: ContactImportMergeStrategy = "SKIP";
    let conflictResolutions: Record<string, "SKIP" | "MERGE_MISSING" | "OVERWRITE"> = {};
    let jsonContacts: any[] | undefined;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData().catch(() => null);
      if (!formData) {
        return apiError("Invalid multipart form-data", "BAD_REQUEST", 400);
      }

      const file = formData.get("file") as File | null;
      if (!file) {
        return apiError("Missing CSV or VCF file in form data ('file' field required)", "BAD_REQUEST", 400);
      }

      if (file.size > MAX_IMPORT_SIZE_BYTES) {
        return apiError(
          `File size (${(file.size / 1024 / 1024).toFixed(1)} MB) exceeds 5 MB maximum limit`,
          "PAYLOAD_TOO_LARGE",
          413
        );
      }

      fileName = file.name || fileName;
      rawText = await file.text();
      const lower = fileName.toLowerCase();
      if (!lower.endsWith(".csv") && !lower.endsWith(".vcf")) {
        return apiError("Only .csv and .vcf contact files are supported", "UNSUPPORTED_FILE_TYPE", 400);
      }
      format = detectFormat(fileName, formData.get("format") as string | undefined, rawText.includes("BEGIN:VCARD"));

      const rawAction = formData.get("action");
      if (typeof rawAction !== "string" || (rawAction !== "preview" && rawAction !== "commit")) {
        return apiError(
          "Invalid or missing 'action' parameter. Supported values: 'preview', 'commit'.",
          "VALIDATION_ERROR",
          400
        );
      }
      action = rawAction;
      duplicatePolicy = normalizeMergeStrategy(formData.get("duplicatePolicy") as string | null);

      const srcParam = (formData.get("sourceType") as string | null)?.toUpperCase();
      if (srcParam && ["PHONE_CONTACTS", "GOOGLE_CONTACTS", "EMAIL_EXPORT", "GENERIC_CSV", "VCARD"].includes(srcParam)) {
        sourceType = srcParam as ContactImportSourceType;
      } else if (format === "VCF") {
        sourceType = "VCARD";
      }

      const resolutionsRaw = formData.get("conflictResolutions") as string | null;
      if (resolutionsRaw) {
        try {
          conflictResolutions = JSON.parse(resolutionsRaw);
        } catch {
          return apiError("Invalid conflictResolutions JSON", "BAD_REQUEST", 400);
        }
      }
    } else {
      const rawJson = await req.text();
      if (rawJson.length > MAX_IMPORT_SIZE_BYTES) {
        return apiError("Payload size exceeds 5 MB maximum limit", "PAYLOAD_TOO_LARGE", 413);
      }

      let body: any = null;
      try {
        body = JSON.parse(rawJson);
      } catch {
        return apiError("Malformed JSON payload", "BAD_REQUEST", 400);
      }

      if (body.action !== undefined) {
        if (body.action !== "commit" && body.action !== "preview") {
          return apiError(
            "Invalid 'action' parameter. Supported values: 'preview', 'commit'.",
            "VALIDATION_ERROR",
            400
          );
        }
        action = body.action;
      } else if (body.contacts && Array.isArray(body.contacts)) {
        action = body.dryRun ? "preview" : "commit";
      } else {
        return apiError(
          "Missing 'action' parameter. Supported values: 'preview', 'commit'.",
          "VALIDATION_ERROR",
          400
        );
      }

      duplicatePolicy = normalizeMergeStrategy(body.duplicatePolicy);
      if (body.fileName && typeof body.fileName === "string") {
        fileName = body.fileName;
      }
      if (body.conflictResolutions && typeof body.conflictResolutions === "object") {
        conflictResolutions = body.conflictResolutions;
      }
      if (body.sourceType && ["PHONE_CONTACTS", "GOOGLE_CONTACTS", "EMAIL_EXPORT", "GENERIC_CSV", "VCARD"].includes(body.sourceType)) {
        sourceType = body.sourceType;
      }

      if (body.vcfContent && typeof body.vcfContent === "string") {
        rawText = body.vcfContent;
        format = "VCF";
        if (fileName === "contacts.csv") fileName = "contacts.vcf";
        if (sourceType === "GENERIC_CSV") sourceType = "VCARD";
      } else if (body.csvContent && typeof body.csvContent === "string") {
        rawText = body.csvContent;
        format = detectFormat(fileName, body.format, rawText.includes("BEGIN:VCARD"));
      } else if (Array.isArray(body.contacts)) {
        jsonContacts = body.contacts;
        format = "JSON";
      } else {
        return apiError(
          "Expected 'csvContent', 'vcfContent', or 'contacts' array in request body",
          "BAD_REQUEST",
          400
        );
      }
    }

    const result = await processContactImport({
      action,
      format,
      fileName,
      sourceType,
      duplicatePolicy,
      conflictResolutions,
      rawText,
      jsonContacts,
      actorId: (authUser as any).id || (authUser as any).userId || "OWNER",
      actorName: (authUser as any).name || (authUser as any).email || "Owner",
    });

    return apiSuccess(result);
  } catch (error: any) {
    if (error instanceof ContactImportHttpError) {
      return apiError(error.message, error.code, error.status, error.details);
    }
    console.error("Contact import API error:", error);
    if (error.message?.includes("UNAUTHORIZED") || error.message?.includes("FORBIDDEN")) {
      return apiError("Only Salon Owners can perform contact imports", "FORBIDDEN", 403);
    }
    return apiError("Contact import operation failed", "SERVER_ERROR", 500);
  }
}
