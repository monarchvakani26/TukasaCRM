"use client";

import React, { useState, useEffect, useCallback, useId } from "react";
import {
  Users,
  Plus,
  RefreshCw,
  Search,
  Filter,
  CheckCircle2,
  Trash2,
  Edit2,
  Eye,
  AlertCircle,
  X,
  Sparkles,
  ShieldCheck,
  Calendar,
  IndianRupee,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export interface SavedSegmentItem {
  _id: string;
  name: string;
  description?: string;
  criteria: {
    tags?: string[];
    minVisits?: number;
    maxVisits?: number;
    minSpend?: number;
    maxSpend?: number;
    daysSinceLastVisitMin?: number;
    daysSinceLastVisitMax?: number;
    gender?: string;
    birthdayMonth?: number;
    whatsappConsent?: string;
  };
  cachedMatchingCount?: number;
  lastCalculatedAt?: string;
  createdBy?: { name: string; email: string };
  createdAt: string;
}

export interface SegmentationBreakdown {
  totalMatching: number;
  eligibleConsented: number;
  excludedOnCooldown: number;
  excludedPending: number;
  excludedOptedOut: number;
  excludedLegacyOrUnknown: number;
  netDispatchable: number;
}

interface SegmentsViewProps {
  onSelectSegment?: (segment: SavedSegmentItem) => void;
  isModal?: boolean;
  onClose?: () => void;
}

export function SegmentsView({
  onSelectSegment,
  isModal = false,
  onClose,
}: SegmentsViewProps) {
  const [segments, setSegments] = useState<SavedSegmentItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [showEditorModal, setShowEditorModal] = useState(false);
  const [editingSegment, setEditingSegment] = useState<SavedSegmentItem | null>(null);

  // Form Fields
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formTags, setFormTags] = useState("");
  const [formMinVisits, setFormMinVisits] = useState<string>("");
  const [formMaxVisits, setFormMaxVisits] = useState<string>("");
  const [formMinSpend, setFormMinSpend] = useState<string>("");
  const [formMaxSpend, setFormMaxSpend] = useState<string>("");
  const [formDaysMin, setFormDaysMin] = useState<string>("");
  const [formDaysMax, setFormDaysMax] = useState<string>("");
  const [formGender, setFormGender] = useState<string>("ALL");
  const [formBirthdayMonth, setFormBirthdayMonth] = useState<string>("");
  const [formConsent, setFormConsent] = useState<string>("ALL");

  // Live Preview State
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewBreakdown, setPreviewBreakdown] = useState<SegmentationBreakdown | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Inspect Modal State
  const [inspectSegment, setInspectSegment] = useState<SavedSegmentItem | null>(null);
  const [inspectBreakdown, setInspectBreakdown] = useState<SegmentationBreakdown | null>(null);
  const [isInspectLoading, setIsInspectLoading] = useState(false);

  const fetchSegments = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/crm/segments");
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setSegments(json.data.segments || []);
      }
    } catch (err) {
      console.error("Failed to load audience segments:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSegments();
  }, [fetchSegments]);

  const compileCriteria = () => {
    const criteria: Record<string, any> = {};

    if (formTags.trim()) {
      criteria.tags = formTags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
    }
    if (formMinVisits !== "") criteria.minVisits = parseInt(formMinVisits, 10);
    if (formMaxVisits !== "") criteria.maxVisits = parseInt(formMaxVisits, 10);
    if (formMinSpend !== "") criteria.minSpend = parseInt(formMinSpend, 10);
    if (formMaxSpend !== "") criteria.maxSpend = parseInt(formMaxSpend, 10);
    if (formDaysMin !== "") criteria.daysSinceLastVisitMin = parseInt(formDaysMin, 10);
    if (formDaysMax !== "") criteria.daysSinceLastVisitMax = parseInt(formDaysMax, 10);
    if (formGender && formGender !== "ALL") criteria.gender = formGender;
    if (formBirthdayMonth !== "") criteria.birthdayMonth = parseInt(formBirthdayMonth, 10);
    if (formConsent && formConsent !== "ALL") criteria.whatsappConsent = formConsent;

    return criteria;
  };

  const handlePreviewCriteria = async () => {
    try {
      setIsPreviewLoading(true);
      setFormError(null);
      const criteria = compileCriteria();

      const res = await fetch("/api/crm/segments/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ criteria }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to calculate audience preview");
      }

      setPreviewBreakdown(json.data.breakdown);
    } catch (err: any) {
      setFormError(err.message || "Failed to calculate preview.");
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const openNewSegmentModal = () => {
    setEditingSegment(null);
    setFormName("");
    setFormDescription("");
    setFormTags("");
    setFormMinVisits("");
    setFormMaxVisits("");
    setFormMinSpend("");
    setFormMaxSpend("");
    setFormDaysMin("");
    setFormDaysMax("");
    setFormGender("ALL");
    setFormBirthdayMonth("");
    setFormConsent("ALL");
    setPreviewBreakdown(null);
    setFormError(null);
    setShowEditorModal(true);
  };

  const openEditSegmentModal = (seg: SavedSegmentItem) => {
    setEditingSegment(seg);
    setFormName(seg.name);
    setFormDescription(seg.description || "");
    setFormTags((seg.criteria.tags || []).join(", "));
    setFormMinVisits(seg.criteria.minVisits !== undefined ? String(seg.criteria.minVisits) : "");
    setFormMaxVisits(seg.criteria.maxVisits !== undefined ? String(seg.criteria.maxVisits) : "");
    setFormMinSpend(seg.criteria.minSpend !== undefined ? String(seg.criteria.minSpend) : "");
    setFormMaxSpend(seg.criteria.maxSpend !== undefined ? String(seg.criteria.maxSpend) : "");
    setFormDaysMin(
      seg.criteria.daysSinceLastVisitMin !== undefined ? String(seg.criteria.daysSinceLastVisitMin) : ""
    );
    setFormDaysMax(
      seg.criteria.daysSinceLastVisitMax !== undefined ? String(seg.criteria.daysSinceLastVisitMax) : ""
    );
    setFormGender(seg.criteria.gender || "ALL");
    setFormBirthdayMonth(
      seg.criteria.birthdayMonth !== undefined ? String(seg.criteria.birthdayMonth) : ""
    );
    setFormConsent(seg.criteria.whatsappConsent || "ALL");
    setPreviewBreakdown(null);
    setFormError(null);
    setShowEditorModal(true);
  };

  const handleSaveSegment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formName.trim() || formName.trim().length < 2) {
      setFormError("Segment name must be at least 2 characters.");
      return;
    }

    try {
      setIsSaving(true);
      const criteria = compileCriteria();
      const payload = {
        name: formName.trim(),
        description: formDescription.trim() || undefined,
        criteria,
      };

      const url = editingSegment ? `/api/crm/segments/${editingSegment._id}` : "/api/crm/segments";
      const method = editingSegment ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to save segment");
      }

      setShowEditorModal(false);
      fetchSegments();
    } catch (err: any) {
      setFormError(err.message || "Failed to save segment.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteSegment = async (id: string, name: string) => {
    if (!window.confirm(`Are you sure you want to delete audience segment "${name}"?`)) {
      return;
    }

    try {
      const res = await fetch(`/api/crm/segments/${id}`, { method: "DELETE" });
      if (res.ok) {
        fetchSegments();
      }
    } catch (err) {
      console.error("Failed to delete segment:", err);
    }
  };

  const handleInspectBreakdown = async (seg: SavedSegmentItem) => {
    setInspectSegment(seg);
    setIsInspectLoading(true);
    try {
      const res = await fetch(`/api/crm/segments/${seg._id}/preview`);
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setInspectBreakdown(json.data.breakdown);
      }
    } catch (err) {
      console.error("Failed to preview segment:", err);
    } finally {
      setIsInspectLoading(false);
    }
  };

  const filteredSegments = segments.filter((s) =>
    s.name.toLowerCase().includes(search.toLowerCase()) ||
    (s.description && s.description.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="space-y-6">
      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-serif text-xl font-bold text-foreground">Saved Audience Segments</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Filter criteria snapshots for targeted promotional campaigns & client groups
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchSegments} isLoading={isLoading}>
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline ml-1.5">Refresh</span>
          </Button>

          <Button
            size="sm"
            variant="default"
            onClick={openNewSegmentModal}
            className="gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white"
          >
            <Plus className="h-4 w-4" />
            <span>New Segment</span>
          </Button>

          {isModal && onClose && (
            <Button variant="ghost" size="sm" onClick={onClose}>
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Search Input */}
      <div className="relative">
        <Search className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          placeholder="Search segments by name or keyword..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 h-10 text-sm"
        />
      </div>

      {/* Segments Cards Grid */}
      {isLoading ? (
        <div className="p-12 text-center text-muted-foreground text-sm flex items-center justify-center gap-2">
          <RefreshCw className="h-4 w-4 animate-spin text-primary" />
          <span>Loading saved audience segments...</span>
        </div>
      ) : filteredSegments.length === 0 ? (
        <Card className="p-8 text-center border-dashed border-border text-muted-foreground">
          <Users className="h-8 w-8 mx-auto text-muted-foreground/60 mb-2" />
          <p className="font-semibold text-sm text-foreground">No Audience Segments Found</p>
          <p className="text-xs mt-1 max-w-sm mx-auto">
            Create tailored audience filters (e.g. VIP clients, high spenders, inactive 60+ days) to power marketing campaigns.
          </p>
          <Button
            size="sm"
            variant="default"
            onClick={openNewSegmentModal}
            className="mt-4 gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white"
          >
            <Plus className="h-4 w-4" />
            <span>Create First Segment</span>
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredSegments.map((seg) => {
            const hasCriteria = Object.keys(seg.criteria || {}).length > 0;
            return (
              <Card
                key={seg._id}
                className="border-border hover:border-primary/50 transition-all flex flex-col justify-between"
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base font-bold text-foreground">
                        {seg.name}
                      </CardTitle>
                      {seg.description && (
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                          {seg.description}
                        </p>
                      )}
                    </div>
                    {onSelectSegment && (
                      <Button
                        size="sm"
                        variant="default"
                        onClick={() => onSelectSegment(seg)}
                        className="text-xs h-8 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        Use in Campaign
                      </Button>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 pt-0">
                  {/* Criteria Chips */}
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {seg.criteria.tags && seg.criteria.tags.length > 0 && (
                      <span className="bg-purple-50 text-purple-700 border border-purple-200 px-2 py-0.5 rounded-full font-medium">
                        Tags: {seg.criteria.tags.join(", ")}
                      </span>
                    )}
                    {seg.criteria.minVisits !== undefined && (
                      <span className="bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-full font-medium">
                        Min Visits: {seg.criteria.minVisits}
                      </span>
                    )}
                    {seg.criteria.minSpend !== undefined && (
                      <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-full font-medium">
                        Min Spend: ₹{seg.criteria.minSpend}
                      </span>
                    )}
                    {seg.criteria.daysSinceLastVisitMin !== undefined && (
                      <span className="bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full font-medium">
                        Inactive &gt;= {seg.criteria.daysSinceLastVisitMin}d
                      </span>
                    )}
                    {seg.criteria.gender && seg.criteria.gender !== "ALL" && (
                      <span className="bg-sky-50 text-sky-700 border border-sky-200 px-2 py-0.5 rounded-full font-medium">
                        Gender: {seg.criteria.gender}
                      </span>
                    )}
                    {seg.criteria.birthdayMonth !== undefined && (
                      <span className="bg-rose-50 text-rose-700 border border-rose-200 px-2 py-0.5 rounded-full font-medium">
                        Birthday Month: {seg.criteria.birthdayMonth}
                      </span>
                    )}
                    {!hasCriteria && (
                      <span className="bg-muted text-muted-foreground px-2 py-0.5 rounded-full font-medium">
                        Target: All Salon Clients
                      </span>
                    )}
                  </div>

                  {/* Actions Bar */}
                  <div className="pt-2 border-t border-border flex items-center justify-between">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleInspectBreakdown(seg)}
                      className="text-xs h-7 px-2 gap-1 text-muted-foreground hover:text-foreground"
                    >
                      <Eye className="h-3 w-3" />
                      <span>Preview Audience</span>
                    </Button>

                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openEditSegmentModal(seg)}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                        title="Edit Segment"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteSegment(seg._id, seg.name)}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                        title="Delete Segment"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Editor Modal */}
      {showEditorModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-xl bg-card border border-border rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-emerald-600" />
                <h3 className="font-serif text-lg font-bold text-foreground">
                  {editingSegment ? "Edit Audience Segment" : "Create Audience Segment"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowEditorModal(false)}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSegment} className="flex-1 overflow-y-auto p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs">
                  {formError}
                </div>
              )}

              {/* Name & Description */}
              <div>
                <label className="text-xs font-semibold text-foreground uppercase tracking-wider block mb-1">
                  Segment Name *
                </label>
                <Input
                  required
                  placeholder="e.g. VIP Regulars or Inactive 60 Days"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="h-10 text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-foreground uppercase tracking-wider block mb-1">
                  Description (Optional)
                </label>
                <Input
                  placeholder="Brief context on this audience segment"
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="h-10 text-sm"
                />
              </div>

              <div className="border-t border-border pt-3 space-y-3">
                <p className="text-xs font-bold text-foreground uppercase tracking-wider">
                  Targeting Filters (Leave blank to match all)
                </p>

                {/* Tags */}
                <div>
                  <label className="text-xs text-muted-foreground block mb-1">
                    Customer Tags (comma separated, e.g. VIP, Bridal, HairSpa)
                  </label>
                  <Input
                    placeholder="VIP, Bridal, Balayage"
                    value={formTags}
                    onChange={(e) => setFormTags(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>

                {/* Visits */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">Min Total Visits</label>
                    <Input
                      type="number"
                      min="0"
                      placeholder="e.g. 3"
                      value={formMinVisits}
                      onChange={(e) => setFormMinVisits(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">Max Total Visits</label>
                    <Input
                      type="number"
                      min="0"
                      placeholder="Optional"
                      value={formMaxVisits}
                      onChange={(e) => setFormMaxVisits(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                {/* Spend in INR */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">Min Spend (₹)</label>
                    <Input
                      type="number"
                      min="0"
                      placeholder="e.g. 5000"
                      value={formMinSpend}
                      onChange={(e) => setFormMinSpend(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">Max Spend (₹)</label>
                    <Input
                      type="number"
                      min="0"
                      placeholder="Optional"
                      value={formMaxSpend}
                      onChange={(e) => setFormMaxSpend(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                {/* Inactivity */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">
                      Days Inactive (Min, e.g. 45)
                    </label>
                    <Input
                      type="number"
                      min="0"
                      placeholder="e.g. 45"
                      value={formDaysMin}
                      onChange={(e) => setFormDaysMin(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">
                      Days Inactive (Max, e.g. 90)
                    </label>
                    <Input
                      type="number"
                      min="0"
                      placeholder="e.g. 90"
                      value={formDaysMax}
                      onChange={(e) => setFormDaysMax(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                {/* Gender & Birthday Month */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">Gender</label>
                    <select
                      value={formGender}
                      onChange={(e) => setFormGender(e.target.value)}
                      className="w-full h-9 rounded-lg border border-input bg-card px-3 text-xs"
                    >
                      <option value="ALL">All Genders</option>
                      <option value="FEMALE">Female</option>
                      <option value="MALE">Male</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground block mb-1">Birthday Month</label>
                    <select
                      value={formBirthdayMonth}
                      onChange={(e) => setFormBirthdayMonth(e.target.value)}
                      className="w-full h-9 rounded-lg border border-input bg-card px-3 text-xs"
                    >
                      <option value="">Any Month</option>
                      <option value="1">January (1)</option>
                      <option value="2">February (2)</option>
                      <option value="3">March (3)</option>
                      <option value="4">April (4)</option>
                      <option value="5">May (5)</option>
                      <option value="6">June (6)</option>
                      <option value="7">July (7)</option>
                      <option value="8">August (8)</option>
                      <option value="9">September (9)</option>
                      <option value="10">October (10)</option>
                      <option value="11">November (11)</option>
                      <option value="12">December (12)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Live Preview Button & Breakdown Card */}
              <div className="pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handlePreviewCriteria}
                  isLoading={isPreviewLoading}
                  className="w-full text-xs gap-1.5"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Calculate Matching Audience Breakdown</span>
                </Button>

                {previewBreakdown && (
                  <div className="mt-3 p-3 rounded-xl border border-border bg-muted/40 space-y-2 text-xs">
                    <div className="flex items-center justify-between font-bold text-foreground">
                      <span>Total Matching Clients:</span>
                      <span className="text-base">{previewBreakdown.totalMatching}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] pt-1 border-t border-border/80">
                      <div className="text-emerald-700 font-semibold">
                        ✓ Eligible Consented: {previewBreakdown.eligibleConsented}
                      </div>
                      <div className="text-amber-700">
                        • 7-Day Cooldown: {previewBreakdown.excludedOnCooldown}
                      </div>
                      <div className="text-muted-foreground">
                        • Pending Consent: {previewBreakdown.excludedPending}
                      </div>
                      <div className="text-rose-700">
                        • Opted Out: {previewBreakdown.excludedOptedOut}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Actions */}
              <div className="pt-4 border-t border-border flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowEditorModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="default"
                  size="sm"
                  isLoading={isSaving}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  {editingSegment ? "Update Segment" : "Save Segment"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inspect Modal */}
      {inspectSegment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="font-bold text-base text-foreground">{inspectSegment.name}</h4>
                <p className="text-xs text-muted-foreground">Live Segment Audience Breakdown</p>
              </div>
              <button
                type="button"
                onClick={() => setInspectSegment(null)}
                className="h-7 w-7 rounded flex items-center justify-center text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isInspectLoading ? (
              <div className="py-8 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                <RefreshCw className="h-4 w-4 animate-spin text-primary" />
                <span>Calculating live counts...</span>
              </div>
            ) : inspectBreakdown ? (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/20 text-center">
                  <p className="text-[11px] text-emerald-800 uppercase font-semibold">
                    Net Dispatchable (Consented & Off Cooldown)
                  </p>
                  <p className="text-3xl font-extrabold text-emerald-700 mt-1">
                    {inspectBreakdown.eligibleConsented}
                  </p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    Will receive promotional broadcast
                  </p>
                </div>

                <div className="space-y-1.5 p-3 rounded-xl border border-border bg-muted/20">
                  <div className="flex justify-between py-1 border-b border-border/60">
                    <span className="font-semibold text-foreground">Total Filter Matches:</span>
                    <span className="font-bold">{inspectBreakdown.totalMatching}</span>
                  </div>
                  <div className="flex justify-between py-1 text-amber-700">
                    <span>Protected by 7-Day Cooldown:</span>
                    <span>{inspectBreakdown.excludedOnCooldown}</span>
                  </div>
                  <div className="flex justify-between py-1 text-muted-foreground">
                    <span>Excluded (Pending Consent):</span>
                    <span>{inspectBreakdown.excludedPending}</span>
                  </div>
                  <div className="flex justify-between py-1 text-rose-700">
                    <span>Excluded (Opted Out):</span>
                    <span>{inspectBreakdown.excludedOptedOut}</span>
                  </div>
                  <div className="flex justify-between py-1 text-muted-foreground">
                    <span>Excluded (Legacy / Unknown):</span>
                    <span>{inspectBreakdown.excludedLegacyOrUnknown}</span>
                  </div>
                </div>

                <Button
                  variant="default"
                  size="sm"
                  onClick={() => setInspectSegment(null)}
                  className="w-full text-xs"
                >
                  Close
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
