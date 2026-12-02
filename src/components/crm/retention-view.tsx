"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Calendar,
  Gift,
  RotateCcw,
  Clock,
  CheckCircle2,
  AlertCircle,
  Play,
  Settings,
  History,
  Power,
  RefreshCw,
  Users,
  ShieldCheck,
  ChevronRight,
  X,
  Sparkles,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/lib/utils";

interface RetentionRuleItem {
  _id: string;
  name: string;
  type: string;
  intervalDays: number;
  templateName: string;
  templateParameters: Record<string, string>;
  isActive: boolean;
  cooldownDays: number;
  executionTimeIST: string;
  lastRunAt?: string;
  nextRunAt?: string;
  totalTriggeredCount: number;
  totalSentCount: number;
  lastExecutionStats?: {
    eligibleCount: number;
    excludedCount: number;
    queuedCount: number;
    failedCount: number;
    campaignId?: string;
    executedAt: string;
  };
  executionHistory?: Array<{
    executionDate: string;
    executedAt: string;
    campaignId?: string;
    campaignName?: string;
    eligibleCount: number;
    excludedCount: number;
    queuedCount: number;
    failedCount: number;
    status: string;
    error?: string;
  }>;
}

export function RetentionView() {
  const [rules, setRules] = useState<RetentionRuleItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // History Modal State
  const [selectedRuleForHistory, setSelectedRuleForHistory] =
    useState<RetentionRuleItem | null>(null);

  // Edit Modal State
  const [editingRule, setEditingRule] = useState<RetentionRuleItem | null>(null);
  const [editCooldown, setEditCooldown] = useState(14);
  const [editTime, setEditTime] = useState("09:30");
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Triggering State
  const [triggeringRuleId, setTriggeringRuleId] = useState<string | null>(null);

  const fetchRules = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/crm/retention-rules");
      const json = await res.json();
      if (json.success && json.data) {
        setRules(json.data.rules || []);
      }
    } catch (err: any) {
      console.error("Failed to load retention rules:", err);
      setActionFeedback({
        type: "error",
        message: "Failed to load retention automations.",
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchRules();
  }, [fetchRules]);

  const handleToggleActive = async (rule: RetentionRuleItem) => {
    try {
      const nextActive = !rule.isActive;
      const res = await fetch(`/api/crm/retention-rules/${rule._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const json = await res.json();
      if (json.success) {
        setRules((prev) =>
          prev.map((r) => (r._id === rule._id ? { ...r, isActive: nextActive } : r))
        );
        setActionFeedback({
          type: "success",
          message: `Rule "${rule.name}" is now ${nextActive ? "ENABLED" : "DISABLED"}.`,
        });
      } else {
        setActionFeedback({
          type: "error",
          message: json.error?.message || "Failed to toggle rule status.",
        });
      }
    } catch (err: any) {
      setActionFeedback({
        type: "error",
        message: err.message || "Failed to update rule.",
      });
    }
  };

  const handleManualTrigger = async (rule: RetentionRuleItem) => {
    try {
      setTriggeringRuleId(rule._id);
      const res = await fetch(`/api/crm/retention-rules/${rule._id}/trigger`, {
        method: "POST",
      });
      const json = await res.json();
      if (json.success) {
        setActionFeedback({
          type: "success",
          message:
            json.data?.message ||
            `Evaluation triggered for "${rule.name}". Found ${json.data?.result?.eligibleCount || 0} eligible clients.`,
        });
        await fetchRules();
      } else {
        setActionFeedback({
          type: "error",
          message: json.error?.message || "Manual trigger failed.",
        });
      }
    } catch (err: any) {
      setActionFeedback({
        type: "error",
        message: err.message || "Failed to trigger evaluation.",
      });
    } finally {
      setTriggeringRuleId(null);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingRule) return;
    try {
      setIsSavingEdit(true);
      const res = await fetch(`/api/crm/retention-rules/${editingRule._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cooldownDays: editCooldown,
          executionTimeIST: editTime,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setActionFeedback({
          type: "success",
          message: `Rule "${editingRule.name}" configuration saved.`,
        });
        setEditingRule(null);
        await fetchRules();
      } else {
        setActionFeedback({
          type: "error",
          message: json.error?.message || "Failed to save configuration.",
        });
      }
    } catch (err: any) {
      setActionFeedback({
        type: "error",
        message: err.message || "Save failed.",
      });
    } finally {
      setIsSavingEdit(false);
    }
  };

  const getRuleIcon = (type: string) => {
    switch (type) {
      case "BIRTHDAY_GREETING":
        return <Gift className="w-5 h-5 text-amber-500" />;
      case "INACTIVE_WINBACK_90":
        return <Sparkles className="w-5 h-5 text-purple-500" />;
      default:
        return <RotateCcw className="w-5 h-5 text-emerald-500" />;
    }
  };

  const totalActive = rules.filter((r) => r.isActive).length;
  const totalTriggered = rules.reduce((sum, r) => sum + r.totalTriggeredCount, 0);
  const totalSent = rules.reduce((sum, r) => sum + r.totalSentCount, 0);

  return (
    <div className="space-y-6">
      {/* Top Banner & Stats */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card className="border-border/60 shadow-sm bg-card">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Active Automations
              </p>
              <p className="text-2xl font-bold mt-1 text-foreground">
                {totalActive}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  / {rules.length}
                </span>
              </p>
            </div>
            <div className="p-2.5 rounded-full bg-emerald-500/10 text-emerald-600">
              <Power className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/60 shadow-sm bg-card">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Total Triggered
              </p>
              <p className="text-2xl font-bold mt-1 text-foreground">
                {totalTriggered.toLocaleString()}
              </p>
            </div>
            <div className="p-2.5 rounded-full bg-primary/10 text-primary">
              <Users className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/60 shadow-sm bg-card">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Confirmed Dispatches
              </p>
              <p className="text-2xl font-bold mt-1 text-foreground">
                {totalSent.toLocaleString()}
              </p>
            </div>
            <div className="p-2.5 rounded-full bg-blue-500/10 text-blue-600">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/60 shadow-sm bg-card">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Daily Evaluator
              </p>
              <p className="text-sm font-semibold mt-1 text-foreground">
                09:30 AM IST
              </p>
              <p className="text-xs text-muted-foreground">Persistent Cron</p>
            </div>
            <div className="p-2.5 rounded-full bg-amber-500/10 text-amber-600">
              <Clock className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Action Notification Banner */}
      {actionFeedback && (
        <div
          className={`p-3.5 rounded-lg flex items-center justify-between text-sm ${
            actionFeedback.type === "success"
              ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20"
              : "bg-red-500/10 text-red-800 dark:text-red-300 border border-red-500/20"
          }`}
        >
          <span>{actionFeedback.message}</span>
          <button
            onClick={() => setActionFeedback(null)}
            className="p-1 hover:bg-black/5 rounded text-muted-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Rules Header & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-foreground">
            Retention Automations & Win-Back Rules
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Automated customer lifecycle workflows targeting completed appointment history and birthdays.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setIsRefreshing(true);
            fetchRules();
          }}
          disabled={isRefreshing || isLoading}
          className="self-start sm:self-auto gap-1.5 text-xs h-9"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* Rules Grid */}
      {isLoading ? (
        <div className="p-12 text-center text-muted-foreground text-sm flex flex-col items-center justify-center space-y-3">
          <RefreshCw className="w-6 h-6 animate-spin text-primary" />
          <p>Loading retention automations...</p>
        </div>
      ) : rules.length === 0 ? (
        <Card className="p-8 text-center text-muted-foreground text-sm">
          No retention rules found. Please refresh to initialize default salon rules.
        </Card>
      ) : (
        <div className="space-y-4">
          {rules.map((rule) => {
            const lastStats = rule.lastExecutionStats;
            return (
              <Card
                key={rule._id}
                className={`transition-all border ${
                  rule.isActive
                    ? "border-border/80 shadow-sm"
                    : "border-border/40 bg-muted/20 opacity-80"
                }`}
              >
                <CardContent className="p-5">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    {/* Left details */}
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <div
                        className={`p-2.5 rounded-lg border shrink-0 ${
                          rule.isActive
                            ? "bg-primary/5 border-primary/20 text-primary"
                            : "bg-muted border-border text-muted-foreground"
                        }`}
                      >
                        {getRuleIcon(rule.type)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-semibold text-base text-foreground">
                            {rule.name}
                          </h3>
                          <Badge
                            variant={rule.isActive ? "default" : "secondary"}
                            className="text-[11px] font-medium"
                          >
                            {rule.isActive ? "ACTIVE" : "DISABLED"}
                          </Badge>
                          <Badge variant="outline" className="text-[10px] text-muted-foreground">
                            {rule.type === "BIRTHDAY_GREETING"
                              ? "Annual Birthday"
                              : `${rule.intervalDays}-Day Interval`}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          Template:{" "}
                          <span className="font-mono text-foreground font-medium">
                            {rule.templateName}
                          </span>{" "}
                          • Cooldown:{" "}
                          <span className="font-medium text-foreground">
                            {rule.cooldownDays} days
                          </span>{" "}
                          • Scheduled:{" "}
                          <span className="font-medium text-foreground">
                            {rule.executionTimeIST} IST
                          </span>
                        </p>
                      </div>
                    </div>

                    {/* Middle stats & counts */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-muted/40 p-3 rounded-lg border border-border/50 text-center">
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                          Last Eligible
                        </p>
                        <p className="text-sm font-bold text-foreground mt-0.5">
                          {lastStats ? lastStats.eligibleCount : 0}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                          Queued
                        </p>
                        <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                          {lastStats ? lastStats.queuedCount : 0}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                          Excluded
                        </p>
                        <p className="text-sm font-bold text-muted-foreground mt-0.5">
                          {lastStats ? lastStats.excludedCount : 0}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                          Next Run
                        </p>
                        <p className="text-[11px] font-medium text-foreground mt-0.5 truncate max-w-[90px]">
                          {rule.nextRunAt ? formatDate(rule.nextRunAt) : "09:30 IST"}
                        </p>
                      </div>
                    </div>

                    {/* Right action controls */}
                    <div className="flex items-center gap-2 self-stretch sm:self-end lg:self-center flex-wrap">
                      <Button
                        size="sm"
                        variant={rule.isActive ? "outline" : "default"}
                        onClick={() => handleToggleActive(rule)}
                        className="text-xs h-9 gap-1.5"
                      >
                        <Power className="w-3.5 h-3.5" />
                        {rule.isActive ? "Disable" : "Enable"}
                      </Button>

                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleManualTrigger(rule)}
                        disabled={triggeringRuleId === rule._id}
                        className="text-xs h-9 gap-1.5"
                      >
                        <Play
                          className={`w-3.5 h-3.5 ${
                            triggeringRuleId === rule._id ? "animate-spin" : ""
                          }`}
                        />
                        {triggeringRuleId === rule._id ? "Evaluating..." : "Run Now"}
                      </Button>

                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedRuleForHistory(rule)}
                        className="text-xs h-9 gap-1 text-muted-foreground hover:text-foreground"
                      >
                        <History className="w-3.5 h-3.5" />
                        History
                      </Button>

                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Configure ${rule.name}`}
                        onClick={() => {
                          setEditingRule(rule);
                          setEditCooldown(rule.cooldownDays);
                          setEditTime(rule.executionTimeIST || "09:30");
                        }}
                        className="text-xs h-9 w-9 p-0 text-muted-foreground hover:text-foreground"
                      >
                        <Settings className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Execution History Modal */}
      {selectedRuleForHistory && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <Card className="w-full max-w-2xl max-h-[85vh] overflow-hidden flex flex-col shadow-xl border-border">
            <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <History className="w-4 h-4 text-primary" />
                  Execution History: {selectedRuleForHistory.name}
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Audit record of recent automated evaluation cycles.
                </p>
              </div>
              <button
                onClick={() => setSelectedRuleForHistory(null)}
                className="p-1 rounded-md text-muted-foreground hover:bg-muted"
              >
                <X className="w-5 h-5" />
              </button>
            </CardHeader>
            <CardContent className="p-4 overflow-y-auto space-y-2 flex-1">
              {!selectedRuleForHistory.executionHistory ||
              selectedRuleForHistory.executionHistory.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  No execution history recorded yet for this rule.
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedRuleForHistory.executionHistory.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-lg border border-border/60 bg-muted/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-foreground">
                            {item.executionDate}
                          </span>
                          <Badge
                            variant={
                              item.status === "SUCCESS"
                                ? "default"
                                : item.status === "NO_ELIGIBLE_CUSTOMERS"
                                ? "secondary"
                                : "outline"
                            }
                            className="text-[10px]"
                          >
                            {item.status}
                          </Badge>
                        </div>
                        <p className="text-muted-foreground mt-0.5">
                          Executed at {formatDate(item.executedAt)}
                          {item.campaignName && ` • Campaign: ${item.campaignName}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-4 text-right">
                        <div>
                          <p className="text-[10px] text-muted-foreground uppercase font-medium">
                            Eligible / Queued
                          </p>
                          <p className="font-bold text-foreground">
                            {item.eligibleCount} / {item.queuedCount}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-muted-foreground uppercase font-medium">
                            Excluded
                          </p>
                          <p className="font-semibold text-muted-foreground">
                            {item.excludedCount}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Edit Rule Settings Modal */}
      {editingRule && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <Card className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden shadow-xl border-border">
            <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between shrink-0">
              <div>
                <CardTitle className="text-base font-bold flex items-center gap-2">
                  <Settings className="w-4 h-4 text-primary" />
                  Configure: {editingRule.name}
                </CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Update cooldown policy and automated execution schedule.
                </p>
              </div>
              <button
                onClick={() => setEditingRule(null)}
                className="p-1 rounded-md text-muted-foreground hover:bg-muted"
              >
                <X className="w-5 h-5" />
              </button>
            </CardHeader>
            <CardContent className="p-5 space-y-4">
              <div>
                <label className="text-xs font-semibold text-foreground block mb-1">
                  Marketing Cooldown Policy (Days)
                </label>
                <Input
                  type="number"
                  min={7}
                  max={90}
                  value={editCooldown}
                  onChange={(e) => setEditCooldown(parseInt(e.target.value, 10) || 7)}
                  className="h-9 text-sm"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Enforces global marketing policy. Cannot be lower than 7 days.
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-foreground block mb-1">
                  Daily Execution Time (24-hr Asia/Kolkata IST)
                </label>
                <Input
                  type="text"
                  placeholder="09:30"
                  value={editTime}
                  onChange={(e) => setEditTime(e.target.value)}
                  className="h-9 text-sm font-mono"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  Format: HH:mm (e.g. &quot;09:30&quot; for 9:30 AM IST).
                </p>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditingRule(null)}
                  disabled={isSavingEdit}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleSaveEdit}
                  disabled={isSavingEdit}
                  className="gap-1.5"
                >
                  {isSavingEdit ? "Saving..." : "Save Configuration"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
