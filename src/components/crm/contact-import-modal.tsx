"use client";

import React, { useState, useRef } from "react";
import {
  UploadCloud,
  FileText,
  AlertCircle,
  CheckCircle2,
  X,
  RefreshCw,
  AlertTriangle,
  ArrowRight,
  ShieldAlert,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface ContactImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

interface PreviewData {
  mode: "preview";
  duplicatePolicy: "SKIP" | "UPDATE";
  totalRows: number;
  validRows: number;
  invalidRows: number;
  intraFileDuplicatesCount: number;
  existingDbDuplicatesCount: number;
  newContactsCount: number;
  existingContactsToUpdateCount: number;
  existingContactsSkippedCount: number;
  consentBreakdown: {
    pending: number;
    consentedFromImport: number;
  };
  sampleErrors?: Array<{ row: number; error: string; raw?: any }>;
  sampleIntraFileDuplicates?: Array<{ row: number; phone: string; firstRow: number }>;
  sampleValidContacts?: Array<{ name: string; phone: string; email?: string; status: string }>;
  message: string;
}

interface CommitSummaryData {
  mode: "commit";
  duplicatePolicy: "SKIP" | "UPDATE";
  totalReceivedRows: number;
  validRows: number;
  invalidRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  writeErrorsCount: number;
  sampleWriteErrors?: string[];
  message: string;
}

const MAX_CSV_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export function ContactImportModal({
  isOpen,
  onClose,
  onSuccess,
}: ContactImportModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [duplicatePolicy, setDuplicatePolicy] = useState<"SKIP" | "UPDATE">("SKIP");
  const [isDragOver, setIsDragOver] = useState(false);
  const [step, setStep] = useState<"SELECT" | "PREVIEW" | "SUCCESS">("SELECT");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<PreviewData | null>(null);
  const [commitSummary, setCommitSummary] = useState<CommitSummaryData | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFileSelection = (selectedFile: File) => {
    setErrorMessage(null);
    if (!selectedFile.name.toLowerCase().endsWith(".csv")) {
      setErrorMessage("Only CSV files (.csv) are accepted for contact import.");
      return;
    }

    if (selectedFile.size > MAX_CSV_SIZE_BYTES) {
      setErrorMessage("File exceeds 5 MB limit. Please upload a smaller CSV file.");
      return;
    }

    setFile(selectedFile);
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
      setErrorMessage("Please select a valid CSV file first.");
      return;
    }

    try {
      setIsLoading(true);
      setErrorMessage(null);

      const formData = new FormData();
      formData.append("file", file);
      formData.append("action", "preview");
      formData.append("duplicatePolicy", duplicatePolicy);

      const res = await fetch("/api/crm/customers/import", {
        method: "POST",
        body: formData,
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to generate CSV preview");
      }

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
    setDuplicatePolicy("SKIP");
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
                Upload CSV contact lists with phone normalization & duplicate protection
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetModal}
            className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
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
                  accept=".csv,text/csv"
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
                      {(file.size / 1024).toFixed(1)} KB • Click or drop another CSV to replace
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <div className="h-12 w-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
                      <UploadCloud className="h-6 w-6" />
                    </div>
                    <p className="font-semibold text-sm text-foreground">
                      Click to browse or drag & drop CSV file
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Max file size: 5 MB (up to 5,000 data rows)
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      Expected headers: <code className="bg-muted px-1 py-0.5 rounded">Name</code>,{" "}
                      <code className="bg-muted px-1 py-0.5 rounded">Phone</code> (optional: Email, Gender, Birthday, Tags, Notes)
                    </p>
                  </div>
                )}
              </div>

              {/* Duplicate Handling Policy */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground uppercase tracking-wider block">
                  Duplicate Phone Policy
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label
                    className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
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
                      <p className="text-sm font-semibold text-foreground">SKIP Duplicates (Recommended)</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Existing salon clients with matching phone numbers remain completely unchanged.
                      </p>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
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
                      <p className="text-sm font-semibold text-foreground">UPDATE Existing</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Updates contact fields (email, address, tags). Strictly preserves existing consent & visit history.
                      </p>
                    </div>
                  </label>
                </div>
              </div>

              {/* Regulatory Notice Banner */}
              <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50/70 text-amber-900 text-xs flex items-start gap-2.5 dark:bg-amber-950/20 dark:border-amber-800 dark:text-amber-200">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
                <p>
                  <strong>Mandatory Consent Policy:</strong> All newly imported customers will be registered with{" "}
                  <code className="font-mono font-bold bg-amber-100 px-1 py-0.5 rounded text-amber-900">PENDING</code>{" "}
                  WhatsApp consent. Marketing dispatches cannot be sent until consent is confirmed via verified verbal/written opt-in.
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
                  Commit & Import{" "}
                  {previewData?.duplicatePolicy === "UPDATE"
                    ? (previewData?.newContactsCount || 0) + (previewData?.existingContactsToUpdateCount || 0)
                    : previewData?.newContactsCount || 0}{" "}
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
        </div>
      </div>
    </div>
  );
}
