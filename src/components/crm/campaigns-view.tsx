"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Send,
  Plus,
  RefreshCw,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  AlertCircle,
  PauseCircle,
  PlayCircle,
  XCircle,
  Eye,
  Trash2,
  Users,
  ShieldCheck,
  Calendar,
  Layers,
  ChevronRight,
  AlertTriangle,
  FileText,
  X,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";
import { SavedSegmentItem, SegmentationBreakdown } from "./segments-view";

interface CampaignItem {
  _id: string;
  name: string;
  description?: string;
  templateName: string;
  templateParameters: Record<string, any>;
  status: "DRAFT" | "SCHEDULED" | "PROCESSING" | "PAUSED" | "COMPLETED" | "CANCELLED";
  isImmutable: boolean;
  scheduledFor: string;
  targetCount: number;
  eligibleCount: number;
  excludedCount: number;
  totalRecipients: number;
  pendingCount: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  skippedCount: number;
  reconciliationRequiredCount: number;
  failureRate: number;
  autoPausedByWatchdog: boolean;
  watchdogTriggeredAt?: string;
  createdBy?: { name: string; email: string };
  createdAt: string;
}

interface RecipientItem {
  _id: string;
  recipientPhone: string;
  recipientName: string;
  status: string;
  attempts: number;
  metaMessageId?: string;
  errorMessage?: string;
  errorCode?: string;
  sentAt?: string;
  deliveredAt?: string;
  readAt?: string;
  failedAt?: string;
  skippedReason?: string;
  createdAt: string;
}

const TEMPLATE_CONFIG: Record<
  string,
  {
    displayName: string;
    description: string;
    fields: Array<{ key: string; label: string; placeholder: string; required: boolean }>;
  }
> = {
  promotional_offer: {
    displayName: "General Promotional Discount",
    description: "Standard discount broadcast for consented salon clients",
    fields: [
      { key: "offerTitle", label: "Offer Title", placeholder: "e.g. VIP Weekend Hair Spa Special", required: true },
      { key: "discountText", label: "Discount / Reward", placeholder: "e.g. 20% OFF or Flat ₹500 OFF", required: true },
      { key: "validityDate", label: "Valid Until", placeholder: "e.g. Sunday, 30th November", required: true },
      { key: "ctaText", label: "Call to Action", placeholder: "e.g. Book online or reply YES", required: false },
    ],
  },
  seasonal_promotion: {
    displayName: "Festive & Seasonal Special",
    description: "Holiday or festive salon package campaign",
    fields: [
      { key: "festivalName", label: "Festival / Season", placeholder: "e.g. Diwali Festive Glow", required: true },
      { key: "treatmentName", label: "Featured Treatment", placeholder: "e.g. Bridal Glow Facial & Keratin", required: true },
      { key: "discountText", label: "Special Price / Discount", placeholder: "e.g. 30% OFF Combo", required: true },
      { key: "validityDate", label: "Valid Until", placeholder: "e.g. 15th November", required: true },
    ],
  },
  weekend_spa_special: {
    displayName: "Weekend Wellness & Spa",
    description: "Targeted weekend relaxation and massage packages",
    fields: [
      { key: "packageName", label: "Package Name", placeholder: "e.g. Luxury Olaplex & Scalp Detox", required: true },
      { key: "priceText", label: "Special Price", placeholder: "e.g. ₹1,999", required: true },
      { key: "weekendDates", label: "Weekend Dates", placeholder: "e.g. This Saturday & Sunday", required: true },
    ],
  },
  reengagement_vip: {
    displayName: "VIP Client Win-Back",
    description: "Re-engage top clients who haven't visited in 45+ days",
    fields: [
      { key: "vipRewardText", label: "Complimentary Reward", placeholder: "e.g. Complimentary Botanical Hair Spa", required: true },
      { key: "expiryDate", label: "Offer Expiry", placeholder: "e.g. Valid for 14 days", required: true },
    ],
  },
  birthday_greeting: {
    displayName: "Personalized Birthday Greeting",
    description: "Celebratory salon gift for clients celebrating birthdays",
    fields: [
      { key: "specialGiftText", label: "Birthday Gift", placeholder: "e.g. Complimentary Blow-Dry & 15% OFF", required: true },
      { key: "validMonth", label: "Birthday Month", placeholder: "e.g. this month", required: true },
    ],
  },
};

export function CampaignsView() {
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [segments, setSegments] = useState<SavedSegmentItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [search, setSearch] = useState("");

  // Create Campaign Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formTemplateName, setFormTemplateName] = useState<string>("promotional_offer");
  const [formTemplateParams, setFormTemplateParams] = useState<Record<string, string>>({
    offerTitle: "Weekend Luxury Hair Spa",
    discountText: "25% OFF",
    validityDate: "Sunday, 30th Nov",
    ctaText: "Reply YES to reserve",
  });
  const [selectedSegmentId, setSelectedSegmentId] = useState<string>("ALL");
  const [scheduledFor, setScheduledFor] = useState(() => {
    const d = new Date();
    d.setMinutes(d.getMinutes() + 15);
    return d.toISOString().slice(0, 16);
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Audience Preview State inside Create Modal
  const [audienceBreakdown, setAudienceBreakdown] = useState<SegmentationBreakdown | null>(null);
  const [isPreviewingAudience, setIsPreviewingAudience] = useState(false);

  // Lifecycle Action Dialog State
  const [actionCampaign, setActionCampaign] = useState<CampaignItem | null>(null);
  const [actionType, setActionType] = useState<"PREPARE" | "PAUSE" | "RESUME" | "CANCEL" | null>(null);
  const [actionReason, setActionReason] = useState("");
  const [isActionLoading, setIsActionLoading] = useState(false);

  // Recipients Inspection Modal State
  const [inspectCampaign, setInspectCampaign] = useState<CampaignItem | null>(null);
  const [recipients, setRecipients] = useState<RecipientItem[]>([]);
  const [isRecipientsLoading, setIsRecipientsLoading] = useState(false);
  const [recipientFilter, setRecipientFilter] = useState("ALL");

  const fetchCampaigns = useCallback(async () => {
    try {
      setIsLoading(true);
      const params = new URLSearchParams();
      if (statusFilter !== "ALL") params.set("status", statusFilter);

      const res = await fetch(`/api/crm/campaigns?${params.toString()}`);
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setCampaigns(json.data.campaigns || []);
      }
    } catch (err) {
      console.error("Failed to fetch campaigns:", err);
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter]);

  const fetchSegments = useCallback(async () => {
    try {
      const res = await fetch("/api/crm/segments");
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setSegments(json.data.segments || []);
      }
    } catch (err) {
      console.error("Failed to fetch saved segments:", err);
    }
  }, []);

  useEffect(() => {
    fetchCampaigns();
    fetchSegments();
  }, [fetchCampaigns, fetchSegments]);

  // Handle Template change in Create Modal
  const handleTemplateChange = (tplName: string) => {
    setFormTemplateName(tplName);
    const cfg = TEMPLATE_CONFIG[tplName];
    if (cfg) {
      const initialParams: Record<string, string> = {};
      cfg.fields.forEach((f) => {
        initialParams[f.key] = "";
      });
      setFormTemplateParams(initialParams);
    }
  };

  // Preview audience for selected segment in Create Modal
  const handleCalculateAudiencePreview = async (segId = selectedSegmentId) => {
    try {
      setIsPreviewingAudience(true);
      let criteria = {};
      if (segId !== "ALL") {
        const found = segments.find((s) => s._id === segId);
        if (found) criteria = found.criteria;
      }

      const res = await fetch("/api/crm/segments/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ criteria }),
      });

      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setAudienceBreakdown(json.data.breakdown);
      }
    } catch (err) {
      console.error("Failed to calculate audience preview:", err);
    } finally {
      setIsPreviewingAudience(false);
    }
  };

  const openCreateModal = () => {
    setFormName("");
    setFormDescription("");
    setFormTemplateName("promotional_offer");
    setFormTemplateParams({
      offerTitle: "Weekend Luxury Hair Spa",
      discountText: "25% OFF",
      validityDate: "Sunday, 30th Nov",
      ctaText: "Reply YES to reserve",
    });
    setSelectedSegmentId("ALL");
    setFormError(null);
    setShowCreateModal(true);
    handleCalculateAudiencePreview("ALL");
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formName.trim() || formName.trim().length < 2) {
      setFormError("Campaign name must be at least 2 characters.");
      return;
    }

    // Validate required template fields
    const tplConfig = TEMPLATE_CONFIG[formTemplateName];
    if (tplConfig) {
      for (const field of tplConfig.fields) {
        if (field.required && !formTemplateParams[field.key]?.trim()) {
          setFormError(`Field "${field.label}" is required for template "${tplConfig.displayName}".`);
          return;
        }
      }
    }

    try {
      setIsSubmitting(true);
      let audienceFilter: any = undefined;
      if (selectedSegmentId !== "ALL") {
        const seg = segments.find((s) => s._id === selectedSegmentId);
        if (seg) audienceFilter = seg.criteria;
      }

      const scheduledIso = scheduledFor ? new Date(scheduledFor).toISOString() : undefined;

      const res = await fetch("/api/crm/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formName.trim(),
          description: formDescription.trim() || undefined,
          templateName: formTemplateName,
          templateParameters: formTemplateParams,
          audienceFilter,
          scheduledFor: scheduledIso,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to create campaign draft");
      }

      setShowCreateModal(false);
      fetchCampaigns();
    } catch (err: any) {
      setFormError(err.message || "An unexpected error occurred.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleExecuteLifecycleAction = async () => {
    if (!actionCampaign || !actionType) return;

    try {
      setIsActionLoading(true);
      let endpoint = "";
      let payload: any = undefined;

      if (actionType === "PREPARE") {
        endpoint = `/api/crm/campaigns/${actionCampaign._id}/prepare`;
      } else if (actionType === "PAUSE") {
        endpoint = `/api/crm/campaigns/${actionCampaign._id}/pause`;
        payload = { reason: actionReason || "Manual Owner Pause" };
      } else if (actionType === "RESUME") {
        endpoint = `/api/crm/campaigns/${actionCampaign._id}/resume`;
      } else if (actionType === "CANCEL") {
        endpoint = `/api/crm/campaigns/${actionCampaign._id}/cancel`;
        payload = { reason: actionReason || "Manual Owner Cancellation" };
      }

      const res = await fetch(endpoint, {
        method: "POST",
        headers: payload ? { "Content-Type": "application/json" } : undefined,
        body: payload ? JSON.stringify(payload) : undefined,
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Failed to execute ${actionType}`);
      }

      setActionCampaign(null);
      setActionType(null);
      setActionReason("");
      fetchCampaigns();
    } catch (err: any) {
      alert(`Error: ${err.message}`);
    } finally {
      setIsActionLoading(false);
    }
  };

  const openRecipientsModal = async (camp: CampaignItem) => {
    setInspectCampaign(camp);
    setIsRecipientsLoading(true);
    setRecipientFilter("ALL");

    try {
      const res = await fetch(`/api/crm/campaigns/${camp._id}/recipients?limit=50`);
      const json = await res.json();
      if (res.ok && json.success && json.data) {
        setRecipients(json.data.recipients || []);
      }
    } catch (err) {
      console.error("Failed to load campaign recipients:", err);
    } finally {
      setIsRecipientsLoading(false);
    }
  };

  const getStatusBadge = (status: CampaignItem["status"]) => {
    switch (status) {
      case "DRAFT":
        return <Badge variant="outline" className="border-amber-400 text-amber-700 bg-amber-50">Draft</Badge>;
      case "SCHEDULED":
        return <Badge variant="info">Scheduled</Badge>;
      case "PROCESSING":
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-800">
            <span className="h-2 w-2 rounded-full bg-purple-600 animate-ping" />
            <span>Processing</span>
          </span>
        );
      case "PAUSED":
        return <Badge variant="warning">Paused</Badge>;
      case "COMPLETED":
        return <Badge variant="success">Completed</Badge>;
      case "CANCELLED":
        return <Badge variant="danger">Cancelled</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const filteredCampaigns = campaigns.filter((c) =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    c.templateName.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* KPI Header Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="p-3.5 border-border">
          <p className="text-[11px] font-semibold text-muted-foreground uppercase">Total Campaigns</p>
          <p className="text-2xl font-bold text-foreground mt-1">{campaigns.length}</p>
        </Card>
        <Card className="p-3.5 border-purple-200 bg-purple-50/20">
          <p className="text-[11px] font-semibold text-purple-800 uppercase">Active / Scheduled</p>
          <p className="text-2xl font-bold text-purple-700 mt-1">
            {campaigns.filter((c) => c.status === "SCHEDULED" || c.status === "PROCESSING").length}
          </p>
        </Card>
        <Card className="p-3.5 border-emerald-200 bg-emerald-50/20">
          <p className="text-[11px] font-semibold text-emerald-800 uppercase">Completed</p>
          <p className="text-2xl font-bold text-emerald-700 mt-1">
            {campaigns.filter((c) => c.status === "COMPLETED").length}
          </p>
        </Card>
        <Card className="p-3.5 border-sky-200 bg-sky-50/20">
          <p className="text-[11px] font-semibold text-sky-800 uppercase">Dispatches Sent</p>
          <p className="text-2xl font-bold text-sky-700 mt-1">
            {campaigns.reduce((sum, c) => sum + (c.sentCount || 0), 0)}
          </p>
        </Card>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {["ALL", "DRAFT", "SCHEDULED", "PROCESSING", "PAUSED", "COMPLETED", "CANCELLED"].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                statusFilter === st
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchCampaigns} isLoading={isLoading}>
            <RefreshCw className="h-4 w-4" />
            <span className="hidden sm:inline ml-1.5">Refresh</span>
          </Button>

          <Button
            size="sm"
            variant="default"
            onClick={openCreateModal}
            className="gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>New Campaign</span>
          </Button>
        </div>
      </div>

      {/* Search Input */}
      <div className="relative">
        <Search className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground pointer-events-none" />
        <Input
          placeholder="Search promotional campaigns by title or template..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9 h-10 text-sm"
        />
      </div>

      {/* Campaign Cards List */}
      {isLoading ? (
        <div className="p-12 text-center text-muted-foreground text-sm flex items-center justify-center gap-2">
          <RefreshCw className="h-4 w-4 animate-spin text-primary" />
          <span>Loading marketing campaigns...</span>
        </div>
      ) : filteredCampaigns.length === 0 ? (
        <Card className="p-10 text-center border-dashed border-border text-muted-foreground">
          <Send className="h-8 w-8 mx-auto text-muted-foreground/60 mb-2" />
          <p className="font-semibold text-sm text-foreground">No Marketing Campaigns Found</p>
          <p className="text-xs mt-1 max-w-sm mx-auto">
            Create scheduled WhatsApp promotional broadcasts with audited audience snapshots, rate-limit protection, and live delivery tracking.
          </p>
          <Button
            size="sm"
            variant="default"
            onClick={openCreateModal}
            className="mt-4 gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white"
          >
            <Plus className="h-4 w-4" />
            <span>Create First Campaign</span>
          </Button>
        </Card>
      ) : (
        <div className="space-y-4">
          {filteredCampaigns.map((camp) => {
            const hasRecipients = (camp.totalRecipients || camp.eligibleCount || 0) > 0;
            const targetTotal = camp.totalRecipients || camp.eligibleCount || 0;
            const progressPercent =
              targetTotal > 0
                ? Math.round((((camp.sentCount || 0) + (camp.skippedCount || 0)) / targetTotal) * 100)
                : 0;

            return (
              <Card
                key={camp._id}
                className="border-border hover:border-primary/40 transition-all overflow-hidden"
              >
                <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Left Column: Title & Template Details */}
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h4 className="font-serif text-lg font-bold text-foreground">{camp.name}</h4>
                      {getStatusBadge(camp.status)}
                      <span className="text-xs bg-muted px-2 py-0.5 rounded font-mono text-muted-foreground">
                        {camp.templateName}
                      </span>
                      {camp.isImmutable && (
                        <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-100/70 px-2 py-0.5 rounded-full flex items-center gap-1">
                          <ShieldCheck className="h-3 w-3" />
                          <span>Snapshot Locked</span>
                        </span>
                      )}
                    </div>

                    {camp.description && (
                      <p className="text-xs text-muted-foreground">{camp.description}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground pt-1">
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        <span>Scheduled: {formatDate(camp.scheduledFor)}</span>
                      </span>
                      <span>•</span>
                      <span>Target: {camp.targetCount || targetTotal}</span>
                      <span>•</span>
                      <span className="text-emerald-700 font-semibold">Eligible: {camp.eligibleCount}</span>
                      <span>•</span>
                      <span className="text-amber-700">Excluded: {camp.excludedCount}</span>
                    </div>

                    {/* Auto-pause Watchdog Alert */}
                    {camp.autoPausedByWatchdog && (
                      <div className="p-2.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" />
                        <span>
                          <strong>Auto-Paused by Failure Watchdog:</strong> High delivery failure rate (&gt; 5%) triggered an automatic pause to protect salon sender score.
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Right Column: Statistics & Actions */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-4 lg:border-l lg:border-border/80 lg:pl-6">
                    {/* Delivery Counters */}
                    <div className="text-center sm:text-right min-w-[140px] space-y-1.5">
                      <div className="flex justify-between sm:justify-end gap-3 text-xs">
                        <span className="text-muted-foreground">Progress:</span>
                        <span className="font-bold text-foreground">
                          {progressPercent}% ({camp.sentCount || 0}/{targetTotal})
                        </span>
                      </div>
                      <div className="w-full sm:w-36 bg-muted h-2 rounded-full overflow-hidden">
                        <div
                          className="bg-emerald-600 h-full transition-all duration-300"
                          style={{ width: `${Math.min(100, progressPercent)}%` }}
                        />
                      </div>
                      <div className="flex justify-between sm:justify-end gap-2 text-[11px] text-muted-foreground">
                        <span className="text-emerald-700">✓ {camp.deliveredCount || 0} Deliv</span>
                        <span className="text-sky-700">★ {camp.readCount || 0} Read</span>
                        {camp.failedCount > 0 && <span className="text-rose-700">✕ {camp.failedCount} Fail</span>}
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2">
                      {camp.status === "DRAFT" && (
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => {
                            setActionCampaign(camp);
                            setActionType("PREPARE");
                          }}
                          className="text-xs h-9 bg-purple-700 hover:bg-purple-800 text-white gap-1.5"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          <span>Lock & Schedule</span>
                        </Button>
                      )}

                      {(camp.status === "SCHEDULED" || camp.status === "PROCESSING") && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setActionCampaign(camp);
                            setActionType("PAUSE");
                            setActionReason("Manual pause by salon owner");
                          }}
                          className="text-xs h-9 text-amber-700 border-amber-300 hover:bg-amber-50 gap-1.5"
                        >
                          <PauseCircle className="h-3.5 w-3.5" />
                          <span>Pause</span>
                        </Button>
                      )}

                      {camp.status === "PAUSED" && (
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => {
                            setActionCampaign(camp);
                            setActionType("RESUME");
                          }}
                          className="text-xs h-9 bg-emerald-700 hover:bg-emerald-800 text-white gap-1.5"
                        >
                          <PlayCircle className="h-3.5 w-3.5" />
                          <span>Resume</span>
                        </Button>
                      )}

                      {camp.status !== "COMPLETED" && camp.status !== "CANCELLED" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setActionCampaign(camp);
                            setActionType("CANCEL");
                            setActionReason("Cancelled by salon owner");
                          }}
                          className="text-xs h-9 text-rose-600 hover:bg-rose-50"
                          title="Cancel Campaign"
                        >
                          <XCircle className="h-4 w-4" />
                        </Button>
                      )}

                      {camp.isImmutable && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openRecipientsModal(camp)}
                          className="text-xs h-9 gap-1"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Recipients</span>
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Campaign Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-2xl bg-card border border-border rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <div className="flex items-center gap-2">
                <Send className="h-5 w-5 text-emerald-600" />
                <h3 className="font-serif text-lg font-bold text-foreground">Create Promotional Campaign</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCampaign} className="flex-1 overflow-y-auto p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs">
                  {formError}
                </div>
              )}

              {/* Campaign Title & Scheduled Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-foreground uppercase tracking-wider block mb-1">
                    Campaign Title *
                  </label>
                  <Input
                    required
                    placeholder="e.g. Diwali Festive Glow 2026"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    className="h-10 text-sm"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-foreground uppercase tracking-wider block mb-1">
                    Scheduled Execution Time
                  </label>
                  <Input
                    type="datetime-local"
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    className="h-10 text-sm"
                  />
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Description (Internal Notes)</label>
                <Input
                  placeholder="Optional context for salon staff"
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="h-9 text-xs"
                />
              </div>

              {/* Template Selection */}
              <div className="border-t border-border pt-3">
                <label className="text-xs font-semibold text-foreground uppercase tracking-wider block mb-1.5">
                  Marketing Template Selection *
                </label>
                <select
                  value={formTemplateName}
                  onChange={(e) => handleTemplateChange(e.target.value)}
                  className="w-full h-10 rounded-lg border border-input bg-card px-3 text-sm font-medium"
                >
                  {Object.entries(TEMPLATE_CONFIG).map(([key, cfg]) => (
                    <option key={key} value={key}>
                      {cfg.displayName} ({key})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-muted-foreground mt-1">
                  {TEMPLATE_CONFIG[formTemplateName]?.description}
                </p>
              </div>

              {/* Dynamic Template Parameters Form */}
              <div className="p-3.5 rounded-xl border border-border bg-muted/20 space-y-3">
                <p className="text-xs font-bold text-foreground uppercase tracking-wider">
                  Template Content Parameters
                </p>

                {TEMPLATE_CONFIG[formTemplateName]?.fields.map((field) => (
                  <div key={field.key}>
                    <label className="text-xs text-muted-foreground block mb-1">
                      {field.label} {field.required && "*"}
                    </label>
                    <Input
                      required={field.required}
                      placeholder={field.placeholder}
                      value={formTemplateParams[field.key] || ""}
                      onChange={(e) =>
                        setFormTemplateParams({
                          ...formTemplateParams,
                          [field.key]: e.target.value,
                        })
                      }
                      className="h-9 text-xs"
                    />
                  </div>
                ))}
              </div>

              {/* Audience Targeting Selection */}
              <div className="border-t border-border pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground uppercase tracking-wider">
                    Target Audience Segment
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleCalculateAudiencePreview(selectedSegmentId)}
                    isLoading={isPreviewingAudience}
                    className="text-xs h-7 text-emerald-700"
                  >
                    Refresh Audience Breakdown
                  </Button>
                </div>

                <select
                  value={selectedSegmentId}
                  onChange={(e) => {
                    setSelectedSegmentId(e.target.value);
                    handleCalculateAudiencePreview(e.target.value);
                  }}
                  className="w-full h-10 rounded-lg border border-input bg-card px-3 text-sm font-medium"
                >
                  <option value="ALL">All Salon Clients (Broad Broadcast)</option>
                  {segments.map((seg) => (
                    <option key={seg._id} value={seg._id}>
                      Saved Segment: {seg.name}
                    </option>
                  ))}
                </select>

                {/* Audience Breakdown Box */}
                {audienceBreakdown && (
                  <div className="p-3.5 rounded-xl border border-border bg-muted/40 space-y-2 text-xs mt-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-foreground">Total Filtered Clients:</span>
                      <span className="font-bold text-sm">{audienceBreakdown.totalMatching}</span>
                    </div>

                    <div className="p-2.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-950 flex items-center justify-between">
                      <span className="font-bold flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        <span>Net Dispatchable Snapshot:</span>
                      </span>
                      <span className="text-base font-extrabold text-emerald-700">
                        {audienceBreakdown.eligibleConsented} Recipients
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground pt-1">
                      <div>• 7-Day Cooldown: {audienceBreakdown.excludedOnCooldown}</div>
                      <div>• Pending Consent: {audienceBreakdown.excludedPending}</div>
                      <div>• Opted Out: {audienceBreakdown.excludedOptedOut}</div>
                      <div>• Legacy/Unknown: {audienceBreakdown.excludedLegacyOrUnknown}</div>
                    </div>
                  </div>
                )}
              </div>

              {/* Submit Actions */}
              <div className="pt-4 border-t border-border flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="default"
                  size="sm"
                  isLoading={isSubmitting}
                  className="bg-emerald-700 hover:bg-emerald-800 text-white"
                >
                  Create Campaign Draft
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Lifecycle Action Confirmation Dialog */}
      {actionCampaign && actionType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-card border border-border rounded-2xl shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-5 w-5 text-amber-600" />
              <h4 className="font-bold text-base text-foreground">
                Confirm {actionType} Campaign
              </h4>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              {actionType === "PREPARE" &&
                `Are you sure you want to lock the audience snapshot for "${actionCampaign.name}"? Once locked, recipients are permanently snapshot in MongoDB and the campaign status transitions to SCHEDULED.`}
              {actionType === "PAUSE" &&
                `Are you sure you want to pause "${actionCampaign.name}"? Queue workers will immediately halt dispatching new messages until resumed.`}
              {actionType === "RESUME" &&
                `Resume dispatching promotional messages for "${actionCampaign.name}"?`}
              {actionType === "CANCEL" &&
                `Are you sure you want to cancel "${actionCampaign.name}"? This is a terminal state; pending recipients will not be dispatched.`}
            </p>

            {(actionType === "PAUSE" || actionType === "CANCEL") && (
              <div>
                <label className="text-xs text-muted-foreground block mb-1">Audit Reason</label>
                <Input
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  placeholder="Optional reason for audit history"
                  className="h-8 text-xs"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setActionCampaign(null);
                  setActionType(null);
                }}
                disabled={isActionLoading}
              >
                Go Back
              </Button>
              <Button
                variant="default"
                size="sm"
                onClick={handleExecuteLifecycleAction}
                isLoading={isActionLoading}
                className={
                  actionType === "CANCEL"
                    ? "bg-rose-600 hover:bg-rose-700 text-white"
                    : actionType === "PAUSE"
                    ? "bg-amber-600 hover:bg-amber-700 text-white"
                    : "bg-emerald-600 hover:bg-emerald-700 text-white"
                }
              >
                Confirm {actionType}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Recipients Inspection Modal */}
      {inspectCampaign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-4xl bg-card border border-border rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <div>
                <h4 className="font-serif text-lg font-bold text-foreground">
                  Recipients Snapshot: {inspectCampaign.name}
                </h4>
                <p className="text-xs text-muted-foreground">
                  Status: {inspectCampaign.status} • Total Snapshot: {inspectCampaign.totalRecipients || inspectCampaign.eligibleCount}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectCampaign(null)}
                className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 border-b border-border flex items-center justify-between gap-3 bg-muted/20">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {["ALL", "PENDING", "SENT", "DELIVERED", "READ", "FAILED", "SKIPPED"].map((st) => (
                  <button
                    key={st}
                    onClick={() => setRecipientFilter(st)}
                    className={`px-2.5 py-1 rounded text-xs font-semibold ${
                      recipientFilter === st
                        ? "bg-emerald-600 text-white"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
              <span className="text-xs text-muted-foreground">
                Showing {recipients.filter((r) => recipientFilter === "ALL" || r.status === recipientFilter).length} recipients
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {isRecipientsLoading ? (
                <div className="py-12 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                  <RefreshCw className="h-4 w-4 animate-spin text-primary" />
                  <span>Loading persistent snapshot records...</span>
                </div>
              ) : recipients.length === 0 ? (
                <p className="text-center text-xs text-muted-foreground py-8">
                  No recipient records found for this campaign.
                </p>
              ) : (
                <div className="border border-border rounded-xl overflow-hidden divide-y divide-border">
                  <div className="bg-muted/40 px-4 py-2 text-xs font-semibold text-muted-foreground grid grid-cols-12 gap-2">
                    <span className="col-span-4">Client</span>
                    <span className="col-span-3">Phone</span>
                    <span className="col-span-2 text-center">Status</span>
                    <span className="col-span-3 text-right">Meta Message ID / Error</span>
                  </div>

                  {recipients
                    .filter((r) => recipientFilter === "ALL" || r.status === recipientFilter)
                    .map((rec) => (
                      <div key={rec._id} className="px-4 py-2.5 text-xs grid grid-cols-12 gap-2 items-center">
                        <span className="col-span-4 font-semibold text-foreground truncate">
                          {rec.recipientName}
                        </span>
                        <span className="col-span-3 text-muted-foreground font-mono">
                          {rec.recipientPhone}
                        </span>
                        <span className="col-span-2 text-center">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              rec.status === "DELIVERED" || rec.status === "READ"
                                ? "bg-emerald-100 text-emerald-800"
                                : rec.status === "SENT"
                                ? "bg-sky-100 text-sky-800"
                                : rec.status === "FAILED"
                                ? "bg-rose-100 text-rose-800"
                                : rec.status === "SKIPPED"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-muted text-muted-foreground"
                            }`}
                          >
                            {rec.status}
                          </span>
                        </span>
                        <span className="col-span-3 text-right font-mono text-[10px] text-muted-foreground truncate">
                          {rec.metaMessageId || rec.errorMessage || rec.skippedReason || "—"}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
