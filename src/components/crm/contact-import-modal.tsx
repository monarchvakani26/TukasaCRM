"use client";

import React, { useState, useRef } from "react";
import {
  UploadCloud,
  FileText,
  AlertCircle,
  CheckCircle2,
  X,
  AlertTriangle,
  ArrowRight,
  ShieldAlert,
  History,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface ContactImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

interface ConflictItem {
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

interface PreviewData {
  mode: "preview";
  format: "CSV" | "VCF" | "JSON";
  duplicatePolicy: "SKIP" | "MERGE_MISSING" | "UPDATE";
  totalRows: number;
  validRows: number;
  invalidRows: number;
  intraFileDuplicatesCount: number;
  existingDbDuplicatesCount: number;
  conflictCount: number;
  newContactsCount: number;
  existingContactsToMergeCount?: number;
  existingContactsToUpdateCount: number;
  existingContactsSkippedCount: number;
  consentBreakdown: {
    whatsappDefault?: string;
    emailDefault?: string;
    pending: number;
    consentedFromImport: number;
  };
  conflicts?: ConflictItem[];
  sampleErrors?: Array<{ row: number; phone?: string; error: string }>;
  sampleIntraFileDuplicates?: Array<{ row: number; phone: string; firstRow?: number; duplicateOfRow?: number }>;
  sampleValidContacts?: Array<{ name: string; phone: string; email?: string; status: string }>;
  message: string;
}

interface CommitSummaryData {
  mode: "commit";
  importId?: string;
  duplicatePolicy: "SKIP" | "MERGE_MISSING" | "UPDATE";
  totalReceivedRows: number;
  validRows: number;
  invalidRows: number;
  insertedCount: number;
  mergedCount?: number;
  updatedCount: number;
  skippedCount: number;
  writeErrorsCount: number;
  sampleWriteErrors?: string[];
  message: string;
}

interface ImportHistoryEntry {
  id: string;
  fileName: string;
  format: string;
  sourceType: string;
  mergeStrategy: string;
  totalRows: number;
  insertedCount: number;
  mergedCount: number;
  updatedCount: number;
  skippedCount: number;
  invalidRows: number;
  conflictCount: number;
  importedByName: string;
  createdAt: string;
}

const MAX_IMPORT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export function ContactImportModal({
  isOpen,
  onClose,
  onSuccess,
}: ContactImportModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [sourceType, setSourceType] = useState<
    "PHONE_CONTACTS" | "GOOGLE_CONTACTS" | "EMAIL_EXPORT" | "GENERIC_CSV" | "VCARD"
  >("PHONE_CONTACTS");
  const [duplicatePolicy, setDuplicatePolicy] = useState<"SKIP" | "MERGE_MISSING" | "UPDATE">("MERGE_MISSING");
  const [conflictResolutions, setConflictResolutions] = useState<
    Record<string, "SKIP" | "MERGE_MISSING" | "OVERWRITE">
  >({});
  const [isDragOver, setIsDragOver] = useState(false);
  const [step, setStep] = useState<"SELECT" | "PREVIEW" | "SUCCESS" | "HISTORY">("SELECT");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<PreviewData | null>(null);
  const [commitSummary, setCommitSummary] = useState<CommitSummaryData | null>(null);
  const [historyList, setHistoryList] = useState<ImportHistoryEntry[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileSelection = (selectedFile: File) => {
    setErrorMessage(null);
    const lower = selectedFile.name.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".vcf")) {
      setErrorMessage("Only CSV (.csv) and vCard (.vcf) contact files are accepted.");
      return;
    }

    if (selectedFile.size > MAX_IMPORT_SIZE_BYTES) {
      setErrorMessage("File exceeds 5 MB limit. Please upload a smaller contact export file.");
      return;
    }

    if (lower.endsWith(".vcf") && sourceType === "GENERIC_CSV") {
      setSourceType("VCARD");
    }
    setFile(selectedFile);
  };

  const loadImportHistory = async () => {
    try {
      setIsLoading(true);
      setErrorMessage(null);
      const res = await fetch("/api/crm/customers/import?limit=15");
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to load import history");
      }
      setHistoryList(json.data.imports || []);
      setStep("HISTORY");
    } catch (err: any) {
      setErrorMessage(err.message || "Could not fetch import history.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileSelection(e.dataTransfer.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };

  const handleRunPreview = async () => {
    if (!file) {
      setErrorMessage("Please select a valid CSV or VCF file first.");
      return;
    }

    try {
      setIsLoading(true);
      setErrorMessage(null);

      const formData = new FormData();
      formData.append("file", file);
      formData.append("action", "preview");
      formData.append("duplicatePolicy", duplicatePolicy);
      formData.append("sourceType", sourceType);

      const res = await fetch("/api/crm/customers/import", {
        method: "POST",
        body: formData,
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to generate import preview");
      }

      const initialResolutions: Record<string, "SKIP" | "MERGE_MISSING" | "OVERWRITE"> = {};
      for (const c of (json.data.conflicts || []) as ConflictItem[]) {
        initialResolutions[c.phone] =
          c.resolution || (duplicatePolicy === "UPDATE" ? "OVERWRITE" : duplicatePolicy);
      }
      setConflictResolutions(initialResolutions);
      setPreviewData(json.data);
      setStep("PREVIEW");
    } catch (err: any) {
      setErrorMessage(err.message || "An error occurred during preview.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleCommitImport = async () => {
    if (!file) return;

    try {
      setIsLoading(true);
      setErrorMessage(null);

      const formData = new FormData();
      formData.append("file", file);
      formData.append("action", "commit");
      formData.append("duplicatePolicy", duplicatePolicy);
      formData.append("sourceType", sourceType);
      formData.append("conflictResolutions", JSON.stringify(conflictResolutions));

      const res = await fetch("/api/crm/customers/import", {
        method: "POST",
        body: formData,
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to execute contact import");
      }

      setCommitSummary(json.data);
      setStep("SUCCESS");
      onSuccess();
    } catch (err: any) {
      setErrorMessage(err.message || "An error occurred during import commit.");
    } finally {
      setIsLoading(false);
    }
  };

  const resetModal = () => {
    setFile(null);
    setDuplicatePolicy("MERGE_MISSING");
    setConflictResolutions({});
    setPreviewData(null);
    setCommitSummary(null);
    setErrorMessage(null);
    setStep("SELECT");
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150">
      <div className="w-full max-w-2xl bg-card border border-border rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <UploadCloud className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-foreground">Import Salon Contacts</h2>
              <p className="text-xs text-muted-foreground">
                Upload CSV or VCF contacts from Phone, Google Contacts, or Email exports
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {step !== "HISTORY" && (
              <Button variant="ghost" size="sm" onClick={loadImportHistory} className="gap-1.5 text-xs">
                <History className="h-3.5 w-3.5" />
                <span>History</span>
              </Button>
            )}
            <button
              type="button"
              onClick={resetModal}
              className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Close modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-3 p-3.5 rounded-xl border border-rose-300 bg-rose-50/80 text-rose-900 text-sm dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-200"
            >
              <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-rose-600" />
              <div>
                <p className="font-semibold text-xs">Import Error</p>
                <p className="text-xs mt-0.5">{errorMessage}</p>
              </div>
            </div>
          )}

          {/* Step 1: File Selection & Options */}
          {step === "SELECT" && (
            <>
              {/* Drag and Drop Box */}
              <div
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onClick={() => fileInputRef.current?.click()}
                className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
                  isDragOver
                    ? "border-primary bg-primary/5"
                    : file
                    ? "border-emerald-400 bg-emerald-50/30 dark:bg-emerald-950/20"
                    : "border-border hover:border-primary/60 hover:bg-muted/40"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.vcf,text/csv,text/vcard"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      handleFileSelection(e.target.files[0]);
                    }
                  }}
                />

                {file ? (
                  <div className="flex flex-col items-center gap-2">
                    <div className="h-12 w-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
                      <FileText className="h-6 w-6" />
                    </div>
                    <p className="font-semibold text-sm text-foreground">{file.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {(file.size / 1024).toFixed(1)} KB • Click or drop another CSV/VCF to replace
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                      <UploadCloud className="h-6 w-6" />
                    </div>
                    <p className="font-semibold text-sm text-foreground">
                      Click to browse or drag & drop CSV / VCF file
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Supports Phone vCard (.vcf), Google Contacts CSV, and Email Exports (max 5 MB / 5,000 rows)
                    </p>
                  </div>
                )}
              </div>

              {/* Contact Source & Duplicate Handling */}
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-semibold text-foreground uppercase tracking-wider block mb-1.5">
                    Contact Export Source
                  </label>
                  <select
                    value={sourceType}
                    onChange={(e) => setSourceType(e.target.value as any)}
                    className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground"
                  >
                    <option value="PHONE_CONTACTS">Phone Contacts (CSV / VCF)</option>
                    <option value="GOOGLE_CONTACTS">Google Contacts Export (CSV / VCF)</option>
                    <option value="EMAIL_EXPORT">Email Contact Export</option>
                    <option value="VCARD">Apple / Standard vCard (.vcf)</option>
                    <option value="GENERIC_CSV">Generic Spreadsheet (.csv)</option>
                  </select>
                </div>

                <label className="text-xs font-semibold text-foreground uppercase tracking-wider block">
                  Duplicate & Conflict Resolution Policy
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                      duplicatePolicy === "MERGE_MISSING"
                        ? "border-primary bg-primary/5 shadow-sm"
                        : "border-border hover:bg-muted/30"
                    }`}
                  >
                    <input
                      type="radio"
                      name="duplicatePolicy"
                      value="MERGE_MISSING"
                      checked={duplicatePolicy === "MERGE_MISSING"}
                      onChange={() => setDuplicatePolicy("MERGE_MISSING")}
                      className="mt-1"
                    />
                    <div>
                      <p className="text-xs font-semibold text-foreground">Safe Merge (Recommended)</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Fills only missing email, birthday, address & tags without overwriting existing data.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                      duplicatePolicy === "SKIP"
                        ? "border-primary bg-primary/5 shadow-sm"
                        : "border-border hover:bg-muted/30"
                    }`}
                  >
                    <input
                      type="radio"
                      name="duplicatePolicy"
                      value="SKIP"
                      checked={duplicatePolicy === "SKIP"}
                      onChange={() => setDuplicatePolicy("SKIP")}
                      className="mt-1"
                    />
                    <div>
                      <p className="text-xs font-semibold text-foreground">SKIP Duplicates</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Existing customers remain untouched; only new contacts are added.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-all ${
                      duplicatePolicy === "UPDATE"
                        ? "border-primary bg-primary/5 shadow-sm"
                        : "border-border hover:bg-muted/30"
                    }`}
                  >
                    <input
                      type="radio"
                      name="duplicatePolicy"
                      value="UPDATE"
                      checked={duplicatePolicy === "UPDATE"}
                      onChange={() => setDuplicatePolicy("UPDATE")}
                      className="mt-1"
                    />
                    <div>
                      <p className="text-xs font-semibold text-foreground">Overwrite Fields</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Updates non-consent profile fields. Consent & history remain protected.
                      </p>
                    </div>
                  </label>
                </div>
              </div>

              {/* Regulatory Notice Banner */}
              <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50/70 text-amber-900 text-xs flex items-start gap-2.5 dark:bg-amber-950/20 dark:border-amber-800 dark:text-amber-200">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                <p>
                  <strong>Mandatory Dual-Channel Consent Policy:</strong> All newly imported contacts default to{" "}
                  <code className="font-mono font-bold bg-amber-100 px-1 py-0.5 rounded text-amber-900">UNKNOWN</code>{" "}
                  for both WhatsApp and Email marketing unless valid opt-in evidence is recorded separately.
                </p>
              </div>
            </>
          )}

          {/* Step 2: Dry-Run Preview Results */}
          {step === "PREVIEW" && previewData && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-sky-300 bg-sky-50/70 text-sky-950 text-xs dark:bg-sky-950/20 dark:border-sky-800 dark:text-sky-200 flex items-center justify-between">
                <div>
                  <p className="font-semibold text-sm">Dry-Run Preview Verified</p>
                  <p className="mt-0.5">{previewData.message}</p>
                </div>
                <Badge variant="info">DRY-RUN (0 WRITES)</Badge>
              </div>

              {/* Stats Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                <div className="p-3 rounded-lg border border-border bg-muted/30">
                  <p className="text-[11px] text-muted-foreground uppercase font-semibold">Total Rows</p>
                  <p className="text-lg font-bold text-foreground mt-0.5">{previewData.totalRows}</p>
                </div>
                <div className="p-3 rounded-lg border border-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/20">
                  <p className="text-[11px] text-emerald-800 uppercase font-semibold">New Contacts</p>
                  <p className="text-lg font-bold text-emerald-700 mt-0.5">+{previewData.newContactsCount}</p>
                </div>
                <div className="p-3 rounded-lg border border-amber-300 bg-amber-50/50 dark:bg-amber-950/20">
                  <p className="text-[11px] text-amber-800 uppercase font-semibold">
                    {previewData.duplicatePolicy === "UPDATE" ? "To Update" : "To Skip"}
                  </p>
                  <p className="text-lg font-bold text-amber-700 mt-0.5">
                    {previewData.duplicatePolicy === "UPDATE"
                      ? previewData.existingContactsToUpdateCount
                      : previewData.existingContactsSkippedCount}
                  </p>
                </div>
                <div className="p-3 rounded-lg border border-rose-300 bg-rose-50/50 dark:bg-rose-950/20">
                  <p className="text-[11px] text-rose-800 uppercase font-semibold">Invalid Rows</p>
                  <p className="text-lg font-bold text-rose-700 mt-0.5">{previewData.invalidRows}</p>
                </div>
              </div>

              {/* Sample Validation Errors */}
              {previewData.sampleErrors && previewData.sampleErrors.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-rose-700 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Row Validation Errors (will be skipped):</span>
                  </p>
                  <div className="max-h-36 overflow-y-auto border border-rose-200 rounded-lg p-2 bg-rose-50/40 text-xs divide-y divide-rose-100">
                    {previewData.sampleErrors.map((err, idx) => (
                      <div key={idx} className="py-1 flex justify-between">
                        <span className="font-semibold text-rose-800">Row {err.row}:</span>
                        <span className="text-rose-700">{err.error}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Conflict Review Table */}
              {previewData.conflicts && previewData.conflicts.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-amber-800 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Conflict Review ({previewData.conflictCount} matching records with field differences):</span>
                  </p>
                  <div className="max-h-48 overflow-y-auto border border-amber-200 rounded-lg divide-y divide-border/60 text-xs bg-amber-50/30 dark:bg-amber-950/10">
                    {previewData.conflicts.map((c) => (
                      <div key={`${c.rowNumber}-${c.phone}`} className="p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-semibold text-foreground">{c.existingName}</span>{" "}
                            <span className="text-muted-foreground">({c.phone})</span>
                            <Badge variant="warning" className="ml-2 text-[10px]">
                              Matched by {c.matchedBy}
                            </Badge>
                          </div>
                          {c.matchedBy === "PHONE" && (
                            <select
                              value={conflictResolutions[c.phone] || "SKIP"}
                              onChange={(e) =>
                                setConflictResolutions((prev) => ({
                                  ...prev,
                                  [c.phone]: e.target.value as any,
                                }))
                              }
                              className="rounded-md border border-border bg-background px-2 py-1 text-[11px]"
                            >
                              <option value="SKIP">Skip</option>
                              <option value="MERGE_MISSING">Merge Missing</option>
                              <option value="OVERWRITE">Overwrite Non-Consent</option>
                            </select>
                          )}
                        </div>
                        <div className="space-y-0.5 text-[11px] text-muted-foreground">
                          {c.diffFields.map((d, i) => (
                            <div key={i}>
                              <strong className="uppercase">{d.field}:</strong>{" "}
                              <span className="line-through">{d.existingValue || "empty"}</span> →{" "}
                              <span className="text-foreground font-medium">{d.incomingValue || "empty"}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Sample Valid Contacts */}
              {previewData.sampleValidContacts && previewData.sampleValidContacts.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-foreground">Sample Contacts to Import:</p>
                  <div className="max-h-40 overflow-y-auto border border-border rounded-lg text-xs divide-y divide-border/60">
                    {previewData.sampleValidContacts.map((c, idx) => (
                      <div key={idx} className="p-2 flex items-center justify-between">
                        <div>
                          <span className="font-semibold text-foreground">{c.name}</span>
                          <span className="text-muted-foreground ml-2">{c.phone}</span>
                        </div>
                        <Badge variant={c.status === "NEW" ? "success" : "secondary"}>
                          {c.status === "NEW" ? "New Client" : "Existing Client"}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step 3: Commit Success Summary */}
          {step === "SUCCESS" && commitSummary && (
            <div className="space-y-4 py-3 text-center">
              <div className="h-14 w-14 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="h-8 w-8" />
              </div>

              <div>
                <h3 className="text-lg font-bold text-foreground">Contact Import Complete</h3>
                <p className="text-xs text-muted-foreground mt-1">{commitSummary.message}</p>
              </div>

              <div className="grid grid-cols-3 gap-3 max-w-md mx-auto text-center pt-2">
                <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/20">
                  <p className="text-xs font-semibold text-emerald-800 uppercase">Inserted</p>
                  <p className="text-2xl font-bold text-emerald-700 mt-1">+{commitSummary.insertedCount}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">PENDING consent</p>
                </div>
                <div className="p-3 rounded-xl border border-sky-300 bg-sky-50/50 dark:bg-sky-950/20">
                  <p className="text-xs font-semibold text-sky-800 uppercase">Updated</p>
                  <p className="text-2xl font-bold text-sky-700 mt-1">{commitSummary.updatedCount}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">Profiles refreshed</p>
                </div>
                <div className="p-3 rounded-xl border border-border bg-muted/40">
                  <p className="text-xs font-semibold text-muted-foreground uppercase">Skipped</p>
                  <p className="text-2xl font-bold text-foreground mt-1">{commitSummary.skippedCount}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">Duplicates intact</p>
                </div>
              </div>
            </div>
          )}
          {/* Step 4: Import History */}
          {step === "HISTORY" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-foreground">Past Contact Imports</h3>
                <Badge variant="secondary">{historyList.length} records</Badge>
              </div>
              {historyList.length === 0 ? (
                <p className="text-xs text-muted-foreground py-8 text-center">
                  No import history recorded yet.
                </p>
              ) : (
                <div className="max-h-80 overflow-y-auto border border-border rounded-xl divide-y divide-border/60 text-xs">
                  {historyList.map((h) => (
                    <div key={h.id} className="p-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-foreground">
                          {h.fileName}{" "}
                          <Badge variant="outline" className="ml-1 text-[10px]">
                            {h.format}
                          </Badge>
                        </p>
                        <p className="text-muted-foreground text-[11px] mt-0.5">
                          {new Date(h.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} • By{" "}
                          {h.importedByName} • Policy: {h.mergeStrategy}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="success">+{h.insertedCount} new</Badge>
                        <Badge variant="info">{h.mergedCount + (h.updatedCount || 0)} merged/upd</Badge>
                        <Badge variant="secondary">{h.skippedCount} skip</Badge>
                        {h.invalidRows > 0 && <Badge variant="danger">{h.invalidRows} err</Badge>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-border flex items-center justify-between bg-muted/20">
          {step === "SELECT" && (
            <>
              <Button variant="outline" size="sm" onClick={resetModal}>
                Cancel
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={handleRunPreview}
                disabled={!file || isLoading}
                isLoading={isLoading}
                className="gap-2"
              >
                <span>Preview Import</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </>
          )}

          {step === "PREVIEW" && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setStep("SELECT")}
                disabled={isLoading}
              >
                Back / Choose File
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={handleCommitImport}
                disabled={isLoading || (previewData?.validRows || 0) === 0}
                isLoading={isLoading}
                className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  Confirm & Import{" "}
                  {(previewData?.newContactsCount || 0) +
                    Object.values(conflictResolutions).filter((v) => v !== "SKIP").length}{" "}
                  Contacts
                </span>
              </Button>
            </>
          )}

          {step === "SUCCESS" && (
            <Button
              variant="default"
              size="sm"
              onClick={resetModal}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              Done & Refresh Customer Directory
            </Button>
          )}

          {step === "HISTORY" && (
            <Button variant="outline" size="sm" onClick={() => setStep("SELECT")} className="w-full">
              Back to Import Upload
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
