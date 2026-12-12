import mongoose, { Schema, Model, Document } from "mongoose";

export type ContactImportFormat = "CSV" | "VCF" | "JSON";
export type ContactImportSourceType =
  | "PHONE_CONTACTS"
  | "GOOGLE_CONTACTS"
  | "EMAIL_EXPORT"
  | "GENERIC_CSV"
  | "VCARD";
export type ContactImportMergeStrategy = "SKIP" | "MERGE_MISSING" | "UPDATE";

export interface IContactImportConflict {
  rowNumber: number;
  phone: string;
  customerId: string;
  existingName: string;
  incomingName: string;
  matchedBy: "PHONE" | "EMAIL";
  diffFields: Array<{
    field: string;
    existingValue?: string;
    incomingValue?: string;
  }>;
  resolution?: "SKIP" | "MERGE_MISSING" | "OVERWRITE";
}

export interface IContactImportDocument extends Document {
  fileName: string;
  format: ContactImportFormat;
  sourceType: ContactImportSourceType;
  status: "PREVIEWED" | "COMPLETED" | "FAILED";
  mergeStrategy: ContactImportMergeStrategy;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  intraFileDuplicatesCount: number;
  existingDbDuplicatesCount: number;
  conflictCount: number;
  insertedCount: number;
  mergedCount: number;
  updatedCount: number;
  skippedCount: number;
  writeErrorsCount: number;
  defaultWhatsappConsent: "PENDING" | "UNKNOWN";
  defaultEmailConsent: "UNKNOWN";
  conflicts: IContactImportConflict[];
  sampleErrors: Array<{ row: number; phone?: string; error: string }>;
  importedBy: string;
  importedByName?: string;
  confirmedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ContactImportSchema = new Schema<IContactImportDocument>(
  {
    fileName: { type: String, required: true, trim: true, maxlength: 200 },
    format: { type: String, enum: ["CSV", "VCF", "JSON"], required: true },
    sourceType: {
      type: String,
      enum: ["PHONE_CONTACTS", "GOOGLE_CONTACTS", "EMAIL_EXPORT", "GENERIC_CSV", "VCARD"],
      default: "GENERIC_CSV",
    },
    status: {
      type: String,
      enum: ["PREVIEWED", "COMPLETED", "FAILED"],
      default: "COMPLETED",
      index: true,
    },
    mergeStrategy: {
      type: String,
      enum: ["SKIP", "MERGE_MISSING", "UPDATE"],
      default: "SKIP",
    },
    totalRows: { type: Number, default: 0, min: 0 },
    validRows: { type: Number, default: 0, min: 0 },
    invalidRows: { type: Number, default: 0, min: 0 },
    intraFileDuplicatesCount: { type: Number, default: 0, min: 0 },
    existingDbDuplicatesCount: { type: Number, default: 0, min: 0 },
    conflictCount: { type: Number, default: 0, min: 0 },
    insertedCount: { type: Number, default: 0, min: 0 },
    mergedCount: { type: Number, default: 0, min: 0 },
    updatedCount: { type: Number, default: 0, min: 0 },
    skippedCount: { type: Number, default: 0, min: 0 },
    writeErrorsCount: { type: Number, default: 0, min: 0 },
    defaultWhatsappConsent: { type: String, enum: ["PENDING", "UNKNOWN"], default: "PENDING" },
    defaultEmailConsent: { type: String, enum: ["UNKNOWN"], default: "UNKNOWN" },
    conflicts: { type: Schema.Types.Mixed, default: [] },
    sampleErrors: { type: Schema.Types.Mixed, default: [] },
    importedBy: { type: String, required: true },
    importedByName: { type: String, trim: true },
    confirmedAt: { type: Date },
  },
  {
    timestamps: true,
    collection: "contact_imports",
  }
);

ContactImportSchema.index({ createdAt: -1 });
ContactImportSchema.index({ importedBy: 1, createdAt: -1 });

export const ContactImport: Model<IContactImportDocument> =
  mongoose.models.ContactImport ||
  mongoose.model<IContactImportDocument>("ContactImport", ContactImportSchema);

export default ContactImport;
