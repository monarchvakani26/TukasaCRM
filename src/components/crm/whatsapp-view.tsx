"use client";

import React, { useState, useEffect, useCallback } from "react";
import { RetentionView } from "@/components/crm/retention-view";
import { CampaignsView } from "@/components/crm/campaigns-view";
import {
  MessageSquare,
  Send,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertCircle,
  Eye,
  Search,
  Filter,
  CheckCheck,
  ShieldCheck,
  Zap,
  ArrowDownLeft,
  ArrowUpRight,
  Phone,
  HelpCircle,
  X,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils";

interface WhatsAppStatusData {
  status: {
    isConfigured: boolean;
    isSimulationMode: boolean;
    configurationError?: string | null;
    apiVersion: string;
    phoneNumberId: string | null;
    businessAccountId: string | null;
    hasAppSecret: boolean;
    hasWebhookVerifyToken: boolean;
    webhookEndpoint: string;
  };
  statistics: {
    totalOutbound: number;
    totalDelivered: number;
    totalRead: number;
    totalFailed: number;
    totalInbound: number;
    deliveryRate: number;
  };
}

interface WhatsAppMessageItem {
  id: string;
  recipientPhone: string;
  customerName: string;
  customerConsent: string;
  direction: "OUTBOUND" | "INBOUND";
  messageType: "TEMPLATE" | "TEXT";
  templateName: string;
  parameters?: Record<string, any>;
  bodyText?: string;
  status: "QUEUED" | "SENT" | "DELIVERED" | "READ" | "FAILED";
  metaMessageId: string | null;
  error: { code?: string; message?: string; details?: any } | null;
  retryCount: number;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  failedAt: string | null;
  createdAt: string;
}

export function WhatsAppView({ userRole }: { userRole?: string }) {
  const [statusData, setStatusData] = useState<WhatsAppStatusData | null>(null);
  const [messages, setMessages] = useState<WhatsAppMessageItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Filters & Pagination
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [directionFilter, setDirectionFilter] = useState("ALL");
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 15,
    totalCount: 0,
    totalPages: 1,
  });

  // Test Message Modal
  const [showTestModal, setShowTestModal] = useState(false);
  const [testPhone, setTestPhone] = useState("");
  const [testTemplate, setTestTemplate] = useState<
    | "appointment_confirmation"
    | "appointment_reminder"
    | "invoice_receipt"
    | "service_followup"
    | "appointment_cancellation"
    | "appointment_reschedule"
  >("appointment_confirmation");
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);

  // Tab & Scheduled Queue State
  const [activeTab, setActiveTab] = useState<"LOGS" | "QUEUE" | "CAMPAIGNS" | "RETENTION">("LOGS");
  const [scheduledJobs, setScheduledJobs] = useState<any[]>([]);
  const [jobCounts, setJobCounts] = useState({
    PENDING: 0,
    PROCESSING: 0,
    COMPLETED: 0,
    FAILED: 0,
    CANCELLED: 0,
  });
  const [isLoadingJobs, setIsLoadingJobs] = useState(false);
  const [isProcessingQueue, setIsProcessingQueue] = useState(false);
  const [jobStatusFilter, setJobStatusFilter] = useState("ALL");
  const [jobsPage, setJobsPage] = useState(1);
  const [jobsTotalPages, setJobsTotalPages] = useState(1);

  // Error Details Modal
  const [selectedError, setSelectedError] = useState<{
    phone: string;
    template: string;
    error: any;
  } | null>(null);

  // Retrying state
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/crm/whatsapp/status");
      const json = await res.json();
      if (json.success && json.data) {
        setStatusData(json.data);
      }
    } catch (err) {
      console.error("Failed to fetch WhatsApp status:", err);
    }
  }, []);

  const fetchMessages = useCallback(
    async (pageToLoad = 1) => {
      try {
        setIsLoading(true);
        const params = new URLSearchParams({
          page: pageToLoad.toString(),
          limit: "15",
          status: statusFilter,
          direction: directionFilter,
        });
        if (search.trim()) params.append("search", search.trim());

        const res = await fetch(`/api/crm/whatsapp/messages?${params.toString()}`);
        const json = await res.json();
        if (json.success && json.data) {
          setMessages(json.data.messages);
          setPagination(json.data.pagination);
        }
      } catch (err) {
        console.error("Failed to fetch WhatsApp messages:", err);
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [search, statusFilter, directionFilter]
  );

  const fetchJobs = useCallback(
    async (page = 1) => {
      try {
        setIsLoadingJobs(true);
        const params = new URLSearchParams({
          page: page.toString(),
          limit: "15",
          status: jobStatusFilter,
        });
        const res = await fetch(`/api/crm/whatsapp/jobs?${params.toString()}`);
        const json = await res.json();
        if (json.success && json.data) {
          setScheduledJobs(json.data.jobs);
          setJobCounts(json.data.counts);
          setJobsTotalPages(json.data.pagination.totalPages);
          setJobsPage(page);
        }
      } catch (err) {
        console.error("Failed to fetch jobs:", err);
      } finally {
        setIsLoadingJobs(false);
      }
    },
    [jobStatusFilter]
  );

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  useEffect(() => {
    if (activeTab === "QUEUE") {
      fetchJobs(1);
    }
  }, [activeTab, fetchJobs]);

  const handleProcessQueue = async (forceJobId?: string) => {
    try {
      setIsProcessingQueue(true);
      const res = await fetch("/api/crm/whatsapp/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forceJobId }),
      });
      const json = await res.json();
      if (!res.ok) {
        alert(json.error || "Failed to trigger queue processing");
        return;
      }
      alert(json.data?.message || "Queue processing completed");
      fetchJobs(jobsPage);
      fetchStatus();
    } catch (err: any) {
      alert("Error triggering queue: " + err.message);
    } finally {
      setIsProcessingQueue(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchMessages(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [fetchMessages]);

  const handleRefresh = () => {
    setIsRefreshing(true);
    fetchStatus();
    if (activeTab === "LOGS") {
      fetchMessages(pagination.page);
    } else {
      fetchJobs(jobsPage);
    }
  };

  const handleSendTestMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    setTestResult(null);

    if (!testPhone.trim() || testPhone.replace(/\D/g, "").length < 10) {
      setTestResult({
        success: false,
        message: "Please enter a valid 10-digit mobile number.",
      });
      return;
    }

    try {
      setIsSendingTest(true);
      const res = await fetch("/api/crm/whatsapp/send-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientPhone: testPhone.trim(),
          templateName: testTemplate,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setTestResult({
          success: true,
          message: json.data.message || "Test message sent successfully!",
        });
        fetchStatus();
        fetchMessages(1);
      } else {
        setTestResult({
          success: false,
          message: json.error || "Failed to dispatch test message.",
        });
      }
    } catch (err: any) {
      setTestResult({
        success: false,
        message: err.message || "Network error occurred.",
      });
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleRetry = async (logId: string) => {
    try {
      setRetryingLogId(logId);
      const res = await fetch("/api/crm/whatsapp/retry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ logId }),
      });
      const json = await res.json();
      if (json.success) {
        fetchStatus();
        fetchMessages(pagination.page);
      } else {
        alert(`Retry failed: ${json.error || "Unknown error"}`);
      }
    } catch (err: any) {
      alert(`Retry request failed: ${err.message}`);
    } finally {
      setRetryingLogId(null);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <MessageSquare className="h-6 w-6 text-emerald-600" />
            <span>WhatsApp Cloud API</span>
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Official Meta WhatsApp Business API integration, delivery webhooks & message audit trail
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="h-9 gap-1.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>

          <Button
            size="sm"
            onClick={() => {
              setTestResult(null);
              setShowTestModal(true);
            }}
            className="h-9 gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Send Test Message</span>
          </Button>
        </div>
      </div>

      {/* Meta API Connection Health Banner */}
      {statusData && (
        <Card className="border-border/80 shadow-xs overflow-hidden">
          {statusData.status.configurationError && (
            <div className="bg-rose-500/15 border-b border-rose-500/30 px-5 py-3 text-xs text-rose-800 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
              <span className="font-semibold">
                Configuration Error: {statusData.status.configurationError}
              </span>
            </div>
          )}
          <div className="bg-muted/40 px-5 py-3.5 border-b border-border flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
              </span>
              <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                Official Meta Cloud API • Version {statusData.status.apiVersion}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {statusData.status.isSimulationMode ? (
                <Badge variant="warning" className="text-[10px] gap-1 px-2.5 py-0.5">
                  <Zap className="h-3 w-3" />
                  <span>Simulation / Dev Mode (Safe Offline)</span>
                </Badge>
              ) : (
                <Badge variant="success" className="text-[10px] gap-1 px-2.5 py-0.5">
                  <ShieldCheck className="h-3 w-3" />
                  <span>Live Production Connected</span>
                </Badge>
              )}
            </div>
          </div>

          <CardContent className="p-5 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
            <div>
              <p className="text-muted-foreground font-medium">Phone Number ID</p>
              <p className="font-mono font-semibold text-foreground mt-0.5">
                {statusData.status.phoneNumberId || "Simulated (Dev Mode)"}
              </p>
            </div>

            <div>
              <p className="text-muted-foreground font-medium">WABA Account ID</p>
              <p className="font-mono font-semibold text-foreground mt-0.5">
                {statusData.status.businessAccountId || "Simulated (Dev Mode)"}
              </p>
            </div>

            <div>
              <p className="text-muted-foreground font-medium">Webhook Security</p>
              <p className="font-semibold text-foreground mt-0.5 flex items-center gap-1.5">
                {statusData.status.hasAppSecret ? (
                  <span className="text-emerald-600 flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>HMAC SHA-256 Active</span>
                  </span>
                ) : (
                  <span className="text-amber-600">Dev Secret Fallback</span>
                )}
              </p>
            </div>

            <div>
              <p className="text-muted-foreground font-medium">Webhook Route</p>
              <p className="font-mono text-muted-foreground text-[11px] mt-0.5 truncate">
                {statusData.status.webhookEndpoint}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Aggregate Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card className="p-4 border-border/80">
          <p className="text-xs font-medium text-muted-foreground">Total Outbound</p>
          <div className="flex items-baseline justify-between mt-1">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {statusData?.statistics.totalOutbound || 0}
            </span>
            <ArrowUpRight className="h-4 w-4 text-primary" />
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">
            {statusData?.statistics.totalDelivered || 0} delivered to handsets
          </p>
        </Card>

        <Card className="p-4 border-border/80">
          <p className="text-xs font-medium text-muted-foreground">Delivery Success Rate</p>
          <div className="flex items-baseline justify-between mt-1">
            <span className="text-2xl font-bold tracking-tight text-emerald-600">
              {statusData?.statistics.deliveryRate ?? 100}%
            </span>
            <CheckCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">Handset receipt confirmation</p>
        </Card>

        <Card className="p-4 border-border/80">
          <p className="text-xs font-medium text-muted-foreground">Inbound Replies</p>
          <div className="flex items-baseline justify-between mt-1">
            <span className="text-2xl font-bold tracking-tight text-foreground">
              {statusData?.statistics.totalInbound || 0}
            </span>
            <ArrowDownLeft className="h-4 w-4 text-blue-600" />
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">Customer texts & STOP opt-outs</p>
        </Card>

        <Card className="p-4 border-border/80">
          <p className="text-xs font-medium text-muted-foreground">Failed / Blocked</p>
          <div className="flex items-baseline justify-between mt-1">
            <span
              className={`text-2xl font-bold tracking-tight ${
                (statusData?.statistics.totalFailed || 0) > 0 ? "text-rose-600" : "text-foreground"
              }`}
            >
              {statusData?.statistics.totalFailed || 0}
            </span>
            <AlertCircle className="h-4 w-4 text-rose-500" />
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">Opted-out or invalid phones</p>
        </Card>
      </div>

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label="WhatsApp Console Sections"
        tabIndex={0}
        className="flex overflow-x-auto border-b border-border/80 gap-5 sm:gap-6 text-sm font-semibold pb-px"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "LOGS"}
          onClick={() => setActiveTab("LOGS")}
          className={`min-h-[44px] pb-3 pt-1 shrink-0 whitespace-nowrap flex items-center gap-2 border-b-2 transition-colors ${
            activeTab === "LOGS"
              ? "border-emerald-600 text-emerald-600 font-bold"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <MessageSquare className="h-4 w-4 shrink-0" />
          <span>Message Logs & Audit Trail</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "QUEUE"}
          onClick={() => setActiveTab("QUEUE")}
          className={`min-h-[44px] pb-3 pt-1 shrink-0 whitespace-nowrap flex items-center gap-2 border-b-2 transition-colors ${
            activeTab === "QUEUE"
              ? "border-emerald-600 text-emerald-600 font-bold"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Clock className="h-4 w-4 shrink-0" />
          <span>Automated Scheduled Queue</span>
          {jobCounts.PENDING > 0 && (
            <span className="rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5">
              {jobCounts.PENDING}
            </span>
          )}
        </button>

        {userRole === "OWNER" && (
          <>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "CAMPAIGNS"}
              onClick={() => setActiveTab("CAMPAIGNS")}
              className={`min-h-[44px] pb-3 pt-1 shrink-0 whitespace-nowrap flex items-center gap-2 border-b-2 transition-colors ${
                activeTab === "CAMPAIGNS"
                  ? "border-emerald-600 text-emerald-600 font-bold"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Send className="h-4 w-4 shrink-0" />
              <span>Promotional Campaigns</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "RETENTION"}
              onClick={() => setActiveTab("RETENTION")}
              className={`min-h-[44px] pb-3 pt-1 shrink-0 whitespace-nowrap flex items-center gap-2 border-b-2 transition-colors ${
                activeTab === "RETENTION"
                  ? "border-emerald-600 text-emerald-600 font-bold"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <RotateCcw className="h-4 w-4 shrink-0" />
              <span>Retention & Win-Back Automations</span>
            </button>
          </>
        )}
      </div>

      {activeTab === "LOGS" && (
        <>
          {/* Filter Toolbar */}
          <Card className="border-border/80 p-3 sm:p-4">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search phone number, customer name, template, or Meta ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-10 text-xs sm:text-sm bg-background"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1.5 bg-muted/50 p-1 rounded-lg border border-border text-xs">
              <span className="text-muted-foreground px-2 font-medium">Status:</span>
              {["ALL", "SENT", "DELIVERED", "READ", "FAILED"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-md font-medium transition-colors ${
                    statusFilter === st
                      ? "bg-background text-foreground shadow-xs font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 bg-muted/50 p-1 rounded-lg border border-border text-xs">
              <span className="text-muted-foreground px-2 font-medium">Type:</span>
              {["ALL", "OUTBOUND", "INBOUND"].map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setDirectionFilter(dir)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-md font-medium transition-colors ${
                    directionFilter === dir
                      ? "bg-background text-foreground shadow-xs font-semibold"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {dir}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {/* Message History List & Table */}
      <Card className="border-border/80 overflow-hidden shadow-xs">
        {/* Mobile Card View */}
        <div className="md:hidden divide-y divide-border/60">
          {isLoading ? (
            <div className="py-12 px-4 text-center text-muted-foreground text-xs">
              <RefreshCw className="h-6 w-6 animate-spin mx-auto text-primary mb-2" />
              <span>Loading WhatsApp message history...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="py-12 px-4 text-center text-muted-foreground text-xs">
              <MessageSquare className="h-8 w-8 mx-auto text-muted-foreground/40 mb-2" />
              <p className="font-medium text-foreground">No WhatsApp messages found</p>
              <p className="text-[11px] mt-0.5">
                Messages dispatched or customer replies will appear here in real-time.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              const isOutbound = msg.direction === "OUTBOUND";
              return (
                <div key={`mob-${msg.id}`} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`p-1.5 rounded-md shrink-0 ${
                          isOutbound
                            ? "bg-primary/10 text-primary"
                            : "bg-blue-500/10 text-blue-600"
                        }`}
                      >
                        {isOutbound ? (
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowDownLeft className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">{msg.customerName}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">+{msg.recipientPhone}</p>
                      </div>
                    </div>
                    <Badge
                      variant={
                        msg.status === "READ" || msg.status === "DELIVERED"
                          ? "success"
                          : msg.status === "QUEUED"
                          ? "warning"
                          : msg.status === "FAILED"
                          ? "danger"
                          : "outline"
                      }
                      className="text-[10px] shrink-0"
                    >
                      {msg.status}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-muted/30 rounded-lg p-2.5 border border-border/60">
                    <div className="min-w-0">
                      {isOutbound ? (
                        <span className="font-mono text-primary font-semibold break-all">
                          {msg.templateName}
                        </span>
                      ) : (
                        <span className="text-foreground font-medium">
                          &ldquo;{msg.bodyText || ""}&rdquo;
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] text-muted-foreground shrink-0">
                      {formatDate(msg.createdAt)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[11px] text-muted-foreground">
                      Consent:{" "}
                      <span
                        className={`font-semibold ${
                          msg.customerConsent === "CONSENTED"
                            ? "text-emerald-600"
                            : msg.customerConsent === "OPTED_OUT"
                            ? "text-rose-600"
                            : "text-amber-600"
                        }`}
                      >
                        {msg.customerConsent}
                      </span>
                    </span>

                    {msg.status === "FAILED" && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setSelectedError({
                              phone: msg.recipientPhone,
                              template: msg.templateName,
                              error: msg.error,
                            })
                          }
                          className="h-9 px-2.5 text-xs text-rose-600 hover:bg-rose-50 border-rose-200"
                        >
                          <Eye className="h-3.5 w-3.5 mr-1" />
                          <span>Error</span>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleRetry(msg.id)}
                          disabled={retryingLogId === msg.id}
                          className="h-9 px-2.5 text-xs hover:bg-primary/10 text-primary border-primary/20"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 mr-1 ${
                              retryingLogId === msg.id ? "animate-spin" : ""
                            }`}
                          />
                          <span>Retry</span>
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop & Tablet Table */}
        <div
          tabIndex={0}
          role="region"
          aria-label="WhatsApp message history table"
          className="hidden md:block overflow-x-auto"
        >
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-muted/50 border-b border-border text-muted-foreground font-semibold">
                <th className="py-3 px-4">Direction & Recipient</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Template / Payload</th>
                <th className="py-3 px-4">Delivery Status</th>
                <th className="py-3 px-4">Timestamps</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-muted-foreground">
                    <RefreshCw className="h-6 w-6 animate-spin mx-auto text-primary mb-2" />
                    <span>Loading WhatsApp message history...</span>
                  </td>
                </tr>
              ) : messages.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-muted-foreground">
                    <MessageSquare className="h-8 w-8 mx-auto text-muted-foreground/40 mb-2" />
                    <p className="font-medium text-foreground">No WhatsApp messages found</p>
                    <p className="text-[11px] mt-0.5">
                      Messages dispatched or customer replies will appear here in real-time.
                    </p>
                  </td>
                </tr>
              ) : (
                messages.map((msg) => {
                  const isOutbound = msg.direction === "OUTBOUND";
                  return (
                    <tr key={msg.id} className="hover:bg-muted/30 transition-colors">
                      {/* Recipient */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`p-1.5 rounded-md ${
                              isOutbound
                                ? "bg-primary/10 text-primary"
                                : "bg-blue-500/10 text-blue-600"
                            }`}
                          >
                            {isOutbound ? (
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowDownLeft className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <div>
                            <span className="font-mono font-semibold text-foreground block">
                              +{msg.recipientPhone}
                            </span>
                            <span className="text-[10px] text-muted-foreground uppercase">
                              {msg.direction} • {msg.messageType}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Customer & Consent */}
                      <td className="py-3 px-4">
                        <div className="space-y-0.5">
                          <span className="font-medium text-foreground block">
                            {msg.customerName}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            Consent:{" "}
                            <span
                              className={`font-semibold ${
                                msg.customerConsent === "CONSENTED"
                                  ? "text-emerald-600"
                                  : msg.customerConsent === "OPTED_OUT"
                                  ? "text-rose-600"
                                  : "text-amber-600"
                              }`}
                            >
                              {msg.customerConsent}
                            </span>
                          </span>
                        </div>
                      </td>

                      {/* Template / Payload */}
                      <td className="py-3 px-4">
                        {isOutbound ? (
                          <div>
                            <span className="font-mono text-primary font-semibold block text-[11px]">
                              {msg.templateName}
                            </span>
                            <span className="text-[10px] text-muted-foreground">
                              {msg.metaMessageId ? `ID: ${msg.metaMessageId.slice(0, 16)}...` : "—"}
                            </span>
                          </div>
                        ) : (
                          <div className="max-w-xs">
                            <span className="text-foreground font-medium line-clamp-1">
                              &ldquo;{msg.bodyText || ""}&rdquo;
                            </span>
                            <span className="text-[10px] text-muted-foreground">Inbound reply</span>
                          </div>
                        )}
                      </td>

                      {/* Delivery Status */}
                      <td className="py-3 px-4">
                        {msg.status === "READ" ? (
                          <Badge variant="success" className="gap-1 text-[10px] py-0.5">
                            <CheckCheck className="h-3 w-3 text-emerald-600" />
                            <span>Read</span>
                          </Badge>
                        ) : msg.status === "DELIVERED" ? (
                          <Badge variant="success" className="gap-1 text-[10px] py-0.5">
                            <CheckCheck className="h-3 w-3" />
                            <span>Delivered</span>
                          </Badge>
                        ) : msg.status === "SENT" ? (
                          <Badge variant="outline" className="gap-1 text-[10px] py-0.5 text-blue-600 border-blue-200">
                            <CheckCircle2 className="h-3 w-3" />
                            <span>Sent to Meta</span>
                          </Badge>
                        ) : msg.status === "QUEUED" ? (
                          <Badge variant="warning" className="gap-1 text-[10px] py-0.5">
                            <Clock className="h-3 w-3" />
                            <span>Queued</span>
                          </Badge>
                        ) : (
                          <Badge variant="danger" className="gap-1 text-[10px] py-0.5">
                            <AlertCircle className="h-3 w-3" />
                            <span>Failed</span>
                          </Badge>
                        )}
                      </td>

                      {/* Timestamps */}
                      <td className="py-3 px-4 text-muted-foreground text-[11px]">
                        <div>{formatDate(msg.createdAt)}</div>
                        {msg.deliveredAt && (
                          <div className="text-[10px] text-emerald-600">
                            Delivered: {formatDate(msg.deliveredAt)}
                          </div>
                        )}
                      </td>

                      {/* Action */}
                      <td className="py-3 px-4 text-right">
                        {msg.status === "FAILED" ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                setSelectedError({
                                  phone: msg.recipientPhone,
                                  template: msg.templateName,
                                  error: msg.error,
                                })
                              }
                              className="h-7 px-2 text-[11px] text-rose-600 hover:bg-rose-50 border-rose-200"
                            >
                              <Eye className="h-3 w-3 mr-1" />
                              <span>Error</span>
                            </Button>

                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleRetry(msg.id)}
                              disabled={retryingLogId === msg.id}
                              className="h-7 px-2 text-[11px] hover:bg-primary/10 text-primary border-primary/20"
                            >
                              <RefreshCw
                                className={`h-3 w-3 mr-1 ${
                                  retryingLogId === msg.id ? "animate-spin" : ""
                                }`}
                              />
                              <span>Retry</span>
                            </Button>
                          </div>
                        ) : (
                          <span className="text-[10px] text-muted-foreground font-mono">
                            {msg.retryCount > 0 ? `Retried (${msg.retryCount})` : "OK"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between p-3.5 border-t border-border bg-muted/20 text-xs">
            <span className="text-muted-foreground">
              Showing Page {pagination.page} of {pagination.totalPages} ({pagination.totalCount} messages)
            </span>

            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchMessages(pagination.page - 1)}
                disabled={pagination.page <= 1}
                className="h-8 px-2.5 text-xs"
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchMessages(pagination.page + 1)}
                disabled={pagination.page >= pagination.totalPages}
                className="h-8 px-2.5 text-xs"
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
      </>
      )}

      {activeTab === "QUEUE" && (
        <div className="space-y-4">
          {/* Queue Toolbar */}
          <Card className="border-border/80 p-3 sm:p-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 bg-muted/50 p-1 rounded-lg border border-border text-xs">
                <span className="text-muted-foreground px-2 font-medium">Job Status:</span>
                {["ALL", "PENDING", "PROCESSING", "COMPLETED", "FAILED", "CANCELLED"].map((st) => (
                  <button
                    key={st}
                    onClick={() => setJobStatusFilter(st)}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                      jobStatusFilter === st
                        ? "bg-background text-foreground shadow-xs font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={() => handleProcessQueue()}
                  isLoading={isProcessingQueue}
                  className="h-9 gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Process Due Queue Now</span>
                </Button>
              </div>
            </div>
          </Card>

          {/* Scheduled Jobs List & Table */}
          <Card className="border-border/80 overflow-hidden shadow-xs">
            {/* Mobile Card View */}
            <div className="md:hidden divide-y divide-border/60">
              {isLoadingJobs ? (
                <div className="py-12 px-4 text-center text-muted-foreground text-xs">
                  <RefreshCw className="h-6 w-6 animate-spin mx-auto text-primary mb-2" />
                  <span>Loading scheduled WhatsApp jobs...</span>
                </div>
              ) : scheduledJobs.length === 0 ? (
                <div className="py-12 px-4 text-center text-muted-foreground text-xs">
                  <Clock className="h-8 w-8 mx-auto text-muted-foreground/40 mb-2" />
                  <p className="font-medium text-foreground">No scheduled jobs in queue</p>
                  <p className="text-[11px] mt-0.5 text-muted-foreground">
                    Reminders (24 hours prior) and follow-up jobs will appear here when appointments are booked.
                  </p>
                </div>
              ) : (
                scheduledJobs.map((job) => (
                  <div key={`mob-job-${job.id}`} className="p-4 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-foreground">
                          {job.jobType === "APPOINTMENT_REMINDER"
                            ? "24-Hour Reminder"
                            : job.jobType === "SERVICE_FOLLOWUP"
                            ? "Post-Visit Follow-Up"
                            : "Digital Receipt"}
                        </p>
                        <p className="text-muted-foreground mt-0.5">
                          {job.customerName} • <span className="font-mono">+91 {job.recipientPhone}</span>
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                          job.status === "COMPLETED"
                            ? "bg-emerald-100 text-emerald-800"
                            : job.status === "PROCESSING"
                            ? "bg-sky-100 text-sky-800 animate-pulse"
                            : job.status === "FAILED"
                            ? "bg-rose-100 text-rose-800"
                            : job.status === "CANCELLED"
                            ? "bg-gray-100 text-gray-700"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {job.status}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground pt-1">
                      <span>
                        {job.scheduledFor
                          ? new Date(job.scheduledFor).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
                          : "Immediate"}{" "}
                        • {job.attempts}/{job.maxAttempts} attempts
                      </span>
                      {(job.status === "PENDING" || job.status === "FAILED") && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleProcessQueue(job.id)}
                          disabled={isProcessingQueue}
                          className="h-9 px-3 text-xs text-emerald-700 border-emerald-300 hover:bg-emerald-50"
                        >
                          Process Now
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-label="Automated scheduled WhatsApp queue table"
              className="hidden md:block overflow-x-auto"
            >
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-muted/50 border-b border-border text-muted-foreground font-semibold">
                    <th className="py-3 px-4">Job Type & Ref</th>
                    <th className="py-3 px-4">Recipient Client</th>
                    <th className="py-3 px-4">Scheduled For</th>
                    <th className="py-3 px-4">Attempts</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {isLoadingJobs ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-muted-foreground">
                        <RefreshCw className="h-6 w-6 animate-spin mx-auto text-primary mb-2" />
                        <span>Loading scheduled WhatsApp jobs...</span>
                      </td>
                    </tr>
                  ) : scheduledJobs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-muted-foreground">
                        <Clock className="h-8 w-8 mx-auto text-muted-foreground/40 mb-2" />
                        <p className="font-medium text-foreground">No scheduled jobs in queue</p>
                        <p className="text-[11px] mt-0.5 text-muted-foreground">
                          Reminders (24 hours prior) and follow-up jobs will appear here when appointments are booked.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    scheduledJobs.map((job) => (
                      <tr key={job.id} className="hover:bg-muted/30 transition-colors">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-foreground">
                            {job.jobType === "APPOINTMENT_REMINDER"
                              ? "24-Hour Reminder"
                              : job.jobType === "SERVICE_FOLLOWUP"
                              ? "Post-Visit Follow-Up"
                              : "Digital Receipt"}
                          </p>
                          {job.appointmentReference && (
                            <span className="text-[10px] font-mono text-muted-foreground">
                              Apt: {job.appointmentReference}
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          <p className="font-medium text-foreground">{job.customerName}</p>
                          <p className="text-[11px] text-muted-foreground font-mono">
                            +91 {job.recipientPhone}
                          </p>
                        </td>

                        <td className="py-3 px-4">
                          <p className="font-medium text-foreground">
                            {job.scheduledFor
                              ? new Date(job.scheduledFor).toLocaleString("en-IN", {
                                  timeZone: "Asia/Kolkata",
                                })
                              : "Immediate"}
                          </p>
                          {job.executedAt && (
                            <p className="text-[10px] text-emerald-600 font-medium">
                              Executed:{" "}
                              {new Date(job.executedAt).toLocaleTimeString("en-IN", {
                                timeZone: "Asia/Kolkata",
                              })}
                            </p>
                          )}
                        </td>

                        <td className="py-3 px-4 font-mono text-[11px]">
                          {job.attempts} / {job.maxAttempts}
                          {job.lastError && (
                            <p className="text-[10px] text-rose-600 truncate max-w-xs" title={job.lastError}>
                              {job.lastError}
                            </p>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${
                              job.status === "COMPLETED"
                                ? "bg-emerald-100 text-emerald-800"
                                : job.status === "PROCESSING"
                                ? "bg-sky-100 text-sky-800 animate-pulse"
                                : job.status === "FAILED"
                                ? "bg-rose-100 text-rose-800"
                                : job.status === "CANCELLED"
                                ? "bg-gray-100 text-gray-700"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {job.status}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-right">
                          {(job.status === "PENDING" || job.status === "FAILED") && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleProcessQueue(job.id)}
                              disabled={isProcessingQueue}
                              className="h-7 px-2 text-[11px] text-emerald-700 border-emerald-300 hover:bg-emerald-50"
                            >
                              Process Now
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Queue Pagination Bar */}
            {jobsTotalPages > 1 && (
              <div className="flex items-center justify-between p-3.5 border-t border-border bg-muted/20 text-xs">
                <span className="text-muted-foreground">
                  Showing Page {jobsPage} of {jobsTotalPages}
                </span>

                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => fetchJobs(jobsPage - 1)}
                    disabled={jobsPage <= 1}
                    className="h-8 px-2.5 text-xs"
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => fetchJobs(jobsPage + 1)}
                    disabled={jobsPage >= jobsTotalPages}
                    className="h-8 px-2.5 text-xs"
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {activeTab === "CAMPAIGNS" && userRole === "OWNER" && <CampaignsView userRole={userRole} />}
      {activeTab === "RETENTION" && userRole === "OWNER" && <RetentionView />}

      {/* Modal: Send Test Message */}
      {showTestModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-card w-full max-w-md max-h-[90dvh] flex flex-col rounded-2xl border border-border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-muted/40 shrink-0">
              <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-emerald-600" />
                <h3 className="font-semibold text-sm text-foreground">
                  Send WhatsApp Test Message
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close test message dialog"
                onClick={() => setShowTestModal(false)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSendTestMessage} className="p-5 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Recipient Mobile Number (Indian 10-Digit)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                    +91
                  </span>
                  <Input
                    placeholder="98160 12345"
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                    className="pl-11 h-10 text-xs font-mono"
                    required
                  />
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">
                  Enter a verified test mobile number to test template delivery safely.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Approved Message Template
                </label>
                <select
                  value={testTemplate}
                  onChange={(e) => setTestTemplate(e.target.value as any)}
                  className="w-full h-10 px-3 rounded-lg border border-input bg-background text-xs font-medium focus:ring-1 focus:ring-primary"
                >
                  <option value="appointment_confirmation">
                    appointment_confirmation (Instant Booking Confirmation)
                  </option>
                  <option value="appointment_reminder">
                    appointment_reminder (24-Hour Salon Reminder)
                  </option>
                  <option value="invoice_receipt">
                    invoice_receipt (Digital Billing Receipt)
                  </option>
                  <option value="service_followup">
                    service_followup (Post-Visit Care & Feedback)
                  </option>
                  <option value="appointment_cancellation">
                    appointment_cancellation (Booking Cancellation Notice)
                  </option>
                  <option value="appointment_reschedule">
                    appointment_reschedule (Appointment Rescheduled Notice)
                  </option>
                </select>
              </div>

              {testResult && (
                <div
                  className={`p-3 rounded-xl text-xs flex items-start gap-2 ${
                    testResult.success
                      ? "bg-emerald-500/10 text-emerald-700 border border-emerald-500/20"
                      : "bg-rose-500/10 text-rose-700 border border-rose-500/20"
                  }`}
                >
                  {testResult.success ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowTestModal(false)}
                  className="h-9 px-3 text-xs"
                >
                  Close
                </Button>
                <Button
                  type="submit"
                  disabled={isSendingTest}
                  className="h-9 px-4 text-xs bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
                >
                  {isSendingTest ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Sending...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      <span>Send Message</span>
                    </>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Error Diagnostic View */}
      {selectedError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-card w-full max-w-lg max-h-[90dvh] flex flex-col rounded-2xl border border-border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between px-5 py-4 border-b border-border bg-rose-500/10 text-rose-900 shrink-0">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-rose-600" />
                <h3 className="font-semibold text-sm">WhatsApp Delivery Failure Details</h3>
              </div>
              <button
                type="button"
                aria-label="Close error details dialog"
                onClick={() => setSelectedError(null)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs overflow-y-auto flex-1">
              <div className="grid grid-cols-2 gap-2 pb-2 border-b border-border">
                <div>
                  <span className="text-muted-foreground">Recipient Phone:</span>
                  <p className="font-mono font-semibold text-foreground">
                    +{selectedError.phone}
                  </p>
                </div>
                <div>
                  <span className="text-muted-foreground">Template Name:</span>
                  <p className="font-mono font-semibold text-foreground">
                    {selectedError.template}
                  </p>
                </div>
              </div>

              <div>
                <span className="text-muted-foreground">Error Code:</span>
                <p className="font-mono font-bold text-rose-600 text-sm mt-0.5">
                  {selectedError.error?.code || "GENERIC_ERROR"}
                </p>
              </div>

              <div>
                <span className="text-muted-foreground">Error Message:</span>
                <p className="text-foreground font-medium mt-0.5 bg-muted/50 p-2.5 rounded-lg border border-border">
                  {selectedError.error?.message || "No specific message returned"}
                </p>
              </div>

              {selectedError.error?.details && (
                <div>
                  <span className="text-muted-foreground">Raw Meta Diagnostic:</span>
                  <pre className="font-mono text-[10px] bg-muted p-2.5 rounded-lg overflow-x-auto max-h-40 mt-0.5 text-foreground">
                    {JSON.stringify(selectedError.error.details, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-border bg-muted/20 text-right">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSelectedError(null)}
                className="h-8 px-3 text-xs"
              >
                Dismiss
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

