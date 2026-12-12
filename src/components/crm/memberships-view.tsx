"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  BadgePercent,
  Plus,
  Search,
  RefreshCw,
  CheckCircle2,
  Clock,
  AlertCircle,
  PauseCircle,
  XCircle,
  PlayCircle,
  Eye,
  X,
  ShieldCheck,
  Sparkles,
  RotateCcw,
  Users,
  IndianRupee,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatDate } from "@/lib/utils";

interface MembershipPlanItem {
  id: string;
  name: string;
  code: string;
  description: string;
  price: number;
  validityDays: number;
  discountType: "NONE" | "PERCENTAGE" | "FLAT";
  discountValue: number;
  maxDiscountPerVisit: number | null;
  eligibilityMode: "ALL" | "INCLUDE" | "EXCLUDE";
  eligibleServiceIds: string[];
  excludedServiceIds: string[];
  freeServices: Array<{
    serviceId: string;
    serviceName: string;
    quantity: number;
    period: "TOTAL" | "MONTHLY";
  }>;
  monthlyBenefits: Array<{
    code: string;
    title: string;
    monthlyLimit: number;
    discountType: string;
    discountValue: number;
  }>;
  isActive: boolean;
}

interface SubscriptionItem {
  id: string;
  membershipNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  planName: string;
  planCode: string;
  discountType: string;
  discountValue: number;
  eligibilityMode: string;
  purchaseAmount: number;
  paymentStatus: string;
  paymentMethod: string | null;
  startDate: string;
  expiryDate: string;
  status: "ACTIVE" | "EXPIRED" | "SUSPENDED" | "CANCELLED";
  totalSavings: number;
  redemptionCount: number;
}

interface RedemptionLogItem {
  id: string;
  membershipNumber: string;
  planName: string;
  customerName: string;
  customerPhone: string;
  benefitType: string;
  discountAmount: number;
  eligibleSubtotal: number;
  billingTransactionId: string;
  redeemedByName: string;
  redeemedAt: string;
}

interface CustomerOption {
  id: string;
  name: string;
  phone: string;
}

interface ServiceOption {
  id: string;
  name: string;
  price: number;
}

export function MembershipsView({ userRole }: { userRole?: string }) {
  const isOwner = userRole === "OWNER";
  const [activeTab, setActiveTab] = useState<"SUBSCRIPTIONS" | "PLANS" | "REDEMPTIONS">("SUBSCRIPTIONS");

  const [memberships, setMemberships] = useState<SubscriptionItem[]>([]);
  const [plans, setPlans] = useState<MembershipPlanItem[]>([]);
  const [redemptions, setRedemptions] = useState<RedemptionLogItem[]>([]);
  const [metrics, setMetrics] = useState({
    activeCount: 0,
    expiringSoonCount: 0,
    activePlansCount: 0,
    totalSavingsRedeemed: 0,
    totalSubscriptionRevenue: 0,
  });

  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Create Plan Modal
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [planName, setPlanName] = useState("");
  const [planCode, setPlanCode] = useState("");
  const [planDescription, setPlanDescription] = useState("");
  const [planPrice, setPlanPrice] = useState(2999);
  const [planValidityDays, setPlanValidityDays] = useState(365);
  const [planDiscountType, setPlanDiscountType] = useState<"NONE" | "PERCENTAGE" | "FLAT">("PERCENTAGE");
  const [planDiscountValue, setPlanDiscountValue] = useState(15);
  const [planMaxCap, setPlanMaxCap] = useState("");
  const [planEligibilityMode, setPlanEligibilityMode] = useState<"ALL" | "INCLUDE" | "EXCLUDE">("ALL");
  const [planSelectedServiceIds, setPlanSelectedServiceIds] = useState<string[]>([]);
  const [planFreeServiceId, setPlanFreeServiceId] = useState("");
  const [planFreeServiceQty, setPlanFreeServiceQty] = useState(1);
  const [planFreeServicePeriod, setPlanFreeServicePeriod] = useState<"TOTAL" | "MONTHLY">("MONTHLY");
  const [servicesList, setServicesList] = useState<ServiceOption[]>([]);
  const [eligibilityServiceSearch, setEligibilityServiceSearch] = useState("");
  const [freeServiceSearch, setFreeServiceSearch] = useState("");
  const [isSavingPlan, setIsSavingPlan] = useState(false);

  // Subscribe Customer Modal
  const [showSubscribeModal, setShowSubscribeModal] = useState(false);
  const [customersList, setCustomersList] = useState<CustomerOption[]>([]);
  const [customerSearchQuery, setCustomerSearchQuery] = useState("");
  const [isSearchingCustomers, setIsSearchingCustomers] = useState(false);
  const [subCustomerId, setSubCustomerId] = useState("");
  const [subCustomerLabel, setSubCustomerLabel] = useState("");
  const [subPlanId, setSubPlanId] = useState("");
  const [subPaymentStatus, setSubPaymentStatus] = useState<"PAID" | "PARTIAL" | "PENDING">("PAID");
  const [subPaymentMethod, setSubPaymentMethod] = useState<"UPI" | "CASH" | "CARD" | "ONLINE">("UPI");
  const [subNotes, setSubNotes] = useState("");
  const [isSubscribing, setIsSubscribing] = useState(false);

  // Membership Profile Drawer
  const [selectedMembershipId, setSelectedMembershipId] = useState<string | null>(null);
  const [profileDetail, setProfileDetail] = useState<any>(null);
  const [isProfileLoading, setIsProfileLoading] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      const params = new URLSearchParams({ limit: "30" });
      if (statusFilter === "EXPIRING_SOON") {
        params.set("expiringWithinDays", "14");
      } else if (statusFilter !== "ALL") {
        params.set("status", statusFilter);
      }
      if (search.trim()) params.set("search", search.trim());

      const [memRes, planRes] = await Promise.all([
        fetch(`/api/crm/memberships?${params.toString()}`),
        fetch("/api/crm/memberships/plans"),
      ]);

      const [memJson, planJson] = await Promise.all([memRes.json(), planRes.json()]);
      if (memRes.ok && memJson.success) {
        setMemberships(memJson.data.memberships || []);
        setMetrics(memJson.data.metrics || {});
        setRedemptions(memJson.data.recentRedemptions || []);
      }
      if (planRes.ok && planJson.success) {
        setPlans(planJson.data.plans || []);
      }
    } catch (err) {
      console.error("Failed to load memberships:", err);
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    const t = setTimeout(() => {
      loadData();
    }, 250);
    return () => clearTimeout(t);
  }, [loadData]);

  const loadAuxOptions = async (searchCust = "") => {
    try {
      const custParams = new URLSearchParams({ limit: "30", sortBy: "createdAt", order: "desc" });
      if (searchCust.trim()) custParams.set("search", searchCust.trim());

      const [custRes, svcRes] = await Promise.all([
        fetch(`/api/crm/customers?${custParams.toString()}`),
        fetch("/api/crm/services?activeOnly=true"),
      ]);
      const [cJson, sJson] = await Promise.all([custRes.json(), svcRes.json()]);
      if (custRes.ok && cJson.success) {
        setCustomersList(
          (cJson.data.customers || []).map((c: any) => ({ id: c.id, name: c.name, phone: c.phone }))
        );
      }
      if (svcRes.ok && sJson.success) {
        setServicesList(
          (sJson.data.services || [])
            .filter((s: any) => s.isActive !== false)
            .map((s: any) => ({ id: s.id, name: s.name, price: s.price }))
        );
      }
    } catch (err) {
      console.error("Failed loading customer/service options:", err);
    }
  };

  useEffect(() => {
    if (!showSubscribeModal) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        setIsSearchingCustomers(true);
        const custParams = new URLSearchParams({ limit: "30", sortBy: "createdAt", order: "desc" });
        if (customerSearchQuery.trim()) custParams.set("search", customerSearchQuery.trim());
        const res = await fetch(`/api/crm/customers?${custParams.toString()}`);
        const json = await res.json();
        if (!cancelled && res.ok && json.success) {
          setCustomersList(
            (json.data.customers || []).map((c: any) => ({ id: c.id, name: c.name, phone: c.phone }))
          );
        }
      } catch (err) {
        console.error("Customer search failed:", err);
      } finally {
        if (!cancelled) setIsSearchingCustomers(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [customerSearchQuery, showSubscribeModal]);

  const openCreatePlanModal = async () => {
    setActionError(null);
    setEligibilityServiceSearch("");
    setFreeServiceSearch("");
    await loadAuxOptions();
    setShowPlanModal(true);
  };

  const openSubscribeModal = async () => {
    setActionError(null);
    setCustomerSearchQuery("");
    setSubCustomerId("");
    setSubCustomerLabel("");
    await loadAuxOptions("");
    if (plans.some((p) => p.isActive)) {
      const firstActive = plans.find((p) => p.isActive);
      if (firstActive) setSubPlanId(firstActive.id);
    }
    setShowSubscribeModal(true);
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    try {
      setIsSavingPlan(true);
      const res = await fetch("/api/crm/memberships/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: planName,
          code: planCode,
          description: planDescription || undefined,
          price: Number(planPrice) || 0,
          validityDays: Number(planValidityDays) || 365,
          discountType: planDiscountType,
          discountValue: planDiscountType === "NONE" ? 0 : Number(planDiscountValue) || 0,
          maxDiscountPerVisit: planMaxCap ? Number(planMaxCap) : undefined,
          eligibilityMode: planEligibilityMode,
          eligibleServiceIds: planEligibilityMode === "INCLUDE" ? planSelectedServiceIds : [],
          excludedServiceIds: planEligibilityMode === "EXCLUDE" ? planSelectedServiceIds : [],
          freeServices: planFreeServiceId
            ? [{ serviceId: planFreeServiceId, quantity: Number(planFreeServiceQty) || 1, period: planFreeServicePeriod }]
            : [],
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || json.error || "Failed to create membership plan");
      }
      setShowPlanModal(false);
      setPlanName("");
      setPlanCode("");
      setPlanDescription("");
      setPlanFreeServiceId("");
      setPlanSelectedServiceIds([]);
      setActionSuccess(json.data.message);
      loadData();
    } catch (err: any) {
      setActionError(err.message || "Error saving plan");
    } finally {
      setIsSavingPlan(false);
    }
  };

  const handleTogglePlanActive = async (plan: MembershipPlanItem) => {
    try {
      const res = await fetch(`/api/crm/memberships/plans/${plan.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !plan.isActive }),
      });
      if (res.ok) {
        setActionSuccess(`Plan "${plan.name}" is now ${!plan.isActive ? "Active" : "Inactive"}.`);
        loadData();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleSubscribeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!subCustomerId || !subPlanId) {
      setActionError("Please select both a customer and a membership plan.");
      return;
    }
    try {
      setIsSubscribing(true);
      const res = await fetch("/api/crm/memberships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: subCustomerId,
          planId: subPlanId,
          paymentStatus: subPaymentStatus,
          paymentMethod: subPaymentStatus !== "PENDING" ? subPaymentMethod : undefined,
          notes: subNotes || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || json.error || "Subscription failed");
      }
      setShowSubscribeModal(false);
      setSubCustomerId("");
      setSubNotes("");
      setActionSuccess(json.data.message);
      loadData();
    } catch (err: any) {
      setActionError(err.message || "Failed to activate membership");
    } finally {
      setIsSubscribing(false);
    }
  };

  const handleMembershipAction = async (
    membershipId: string,
    action: "RENEW" | "SUSPEND" | "REACTIVATE" | "CANCEL"
  ) => {
    try {
      setActionError(null);
      const res = await fetch(`/api/crm/memberships/${membershipId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || json.error || "Action failed");
      }
      setActionSuccess(json.data.message);
      loadData();
      if (selectedMembershipId === membershipId) {
        openProfileDrawer(membershipId);
      }
    } catch (err: any) {
      setActionError(err.message);
    }
  };

  const openProfileDrawer = async (id: string) => {
    setSelectedMembershipId(id);
    setIsProfileLoading(true);
    try {
      const res = await fetch(`/api/crm/memberships/${id}`);
      const json = await res.json();
      if (res.ok && json.success) {
        setProfileDetail(json.data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsProfileLoading(false);
    }
  };

  const statusBadge = (st: string) => {
    if (st === "ACTIVE") return <Badge variant="success">Active</Badge>;
    if (st === "EXPIRED") return <Badge variant="warning">Expired</Badge>;
    if (st === "SUSPENDED") return <Badge variant="info">Suspended</Badge>;
    return <Badge variant="danger">Cancelled</Badge>;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Memberships &amp; Benefits
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Manage salon membership plans, subscriptions, and WhatsApp OTP-verified redemptions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isOwner && (
            <Button variant="outline" size="sm" onClick={openCreatePlanModal} className="gap-1.5">
              <Sparkles className="h-4 w-4" />
              <span>New Plan</span>
            </Button>
          )}
          <Button variant="default" size="sm" onClick={openSubscribeModal} className="gap-1.5">
            <Plus className="h-4 w-4" />
            <span>Subscribe Customer</span>
          </Button>
        </div>
      </div>

      {actionError && (
        <div className="p-3.5 rounded-xl border border-rose-300 bg-rose-50/70 text-rose-900 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button type="button" onClick={() => setActionError(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {actionSuccess && (
        <div className="p-3.5 rounded-xl border border-emerald-300 bg-emerald-50/70 text-emerald-900 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{actionSuccess}</span>
          </div>
          <button type="button" onClick={() => setActionSuccess(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPI Dashboard */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-border/80">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground uppercase">Active Members</p>
            <p className="text-2xl font-bold text-foreground mt-1">{metrics.activeCount}</p>
          </CardContent>
        </Card>
        <Card className="border-border/80">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-amber-700 uppercase">Expiring in 14d</p>
            <p className="text-2xl font-bold text-amber-700 mt-1">{metrics.expiringSoonCount}</p>
          </CardContent>
        </Card>
        <Card className="border-border/80">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground uppercase">Active Plans</p>
            <p className="text-2xl font-bold text-foreground mt-1">{metrics.activePlansCount}</p>
          </CardContent>
        </Card>
        <Card className="border-border/80">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-emerald-700 uppercase">Savings Redeemed</p>
            <p className="text-2xl font-bold text-emerald-700 mt-1">
              {formatCurrency(metrics.totalSavingsRedeemed || 0)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {(["SUBSCRIPTIONS", "PLANS", "REDEMPTIONS"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === tab
                ? "bg-primary text-primary-foreground"
                : "bg-muted/40 text-muted-foreground hover:bg-muted"
            }`}
          >
            {tab === "SUBSCRIPTIONS"
              ? `Subscriptions (${memberships.length})`
              : tab === "PLANS"
                ? `Membership Plans (${plans.length})`
                : `Redemption History (${redemptions.length})`}
          </button>
        ))}
      </div>

      {/* Subscriptions Tab */}
      {activeTab === "SUBSCRIPTIONS" && (
        <Card className="border-border/80 shadow-sm">
          <CardHeader className="border-b border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by membership #, customer, or phone..."
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-input bg-background text-sm"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-medium"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active Only</option>
                <option value="EXPIRING_SOON">Expiring Within 14 Days</option>
                <option value="EXPIRED">Expired</option>
                <option value="SUSPENDED">Suspended</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
              <Button variant="ghost" size="sm" onClick={loadData}>
                <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {memberships.length === 0 ? (
              <div className="p-10 text-center text-sm text-muted-foreground">
                No customer memberships match the current filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border/80 bg-muted/30 text-xs font-semibold text-muted-foreground uppercase">
                      <th className="py-3 px-4">Membership #</th>
                      <th className="py-3 px-4">Customer</th>
                      <th className="py-3 px-4">Plan &amp; Benefit</th>
                      <th className="py-3 px-4">Validity</th>
                      <th className="py-3 px-4">Saved</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {memberships.map((m) => (
                      <tr key={m.id} className="hover:bg-muted/20">
                        <td className="py-3.5 px-4 font-mono font-bold text-xs">{m.membershipNumber}</td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-foreground">{m.customerName}</p>
                          <p className="text-xs text-muted-foreground font-mono">+91 {m.customerPhone}</p>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-foreground">{m.planName}</p>
                          <p className="text-xs text-muted-foreground">
                            {m.discountType === "PERCENTAGE"
                              ? `${m.discountValue}% off`
                              : m.discountType === "FLAT"
                                ? `${formatCurrency(m.discountValue)} off`
                                : "Benefit allowance"}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-muted-foreground whitespace-nowrap">
                          {formatDate(m.startDate)} → {formatDate(m.expiryDate)}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-emerald-700 font-mono">
                          {formatCurrency(m.totalSavings)}
                        </td>
                        <td className="py-3.5 px-4">{statusBadge(m.status)}</td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button size="sm" variant="outline" onClick={() => openProfileDrawer(m.id)} className="h-8 px-2.5 text-xs gap-1">
                              <Eye className="h-3.5 w-3.5" />
                              <span>Profile</span>
                            </Button>
                            {m.status !== "CANCELLED" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleMembershipAction(m.id, "RENEW")}
                                className="h-8 px-2.5 text-xs gap-1"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                <span>Renew</span>
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Plans Tab */}
      {activeTab === "PLANS" && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {plans.map((p) => (
            <Card key={p.id} className="border-border/80 flex flex-col justify-between">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base font-bold">{p.name}</CardTitle>
                    <p className="text-xs font-mono text-muted-foreground mt-0.5">{p.code}</p>
                  </div>
                  <Badge variant={p.isActive ? "success" : "secondary"}>
                    {p.isActive ? "Active" : "Inactive"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex items-baseline justify-between border-y border-border/60 py-2">
                  <span className="text-lg font-bold text-foreground">{formatCurrency(p.price)}</span>
                  <span className="text-muted-foreground">{p.validityDays} days validity</span>
                </div>
                {p.description && <p className="text-muted-foreground">{p.description}</p>}
                <div className="space-y-1">
                  <p>
                    <strong>Discount:</strong>{" "}
                    {p.discountType === "PERCENTAGE"
                      ? `${p.discountValue}%`
                      : p.discountType === "FLAT"
                        ? formatCurrency(p.discountValue)
                        : "None"}
                    {p.maxDiscountPerVisit ? ` (cap ${formatCurrency(p.maxDiscountPerVisit)})` : ""}
                  </p>
                  <p>
                    <strong>Eligibility:</strong> {p.eligibilityMode}
                  </p>
                  {p.freeServices.length > 0 && (
                    <p>
                      <strong>Free Services:</strong>{" "}
                      {p.freeServices.map((f) => `${f.quantity}× ${f.serviceName} (${f.period})`).join(", ")}
                    </p>
                  )}
                </div>
                {isOwner && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleTogglePlanActive(p)}
                    className="w-full mt-2"
                  >
                    {p.isActive ? "Deactivate Plan" : "Activate Plan"}
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Redemptions Tab */}
      {activeTab === "REDEMPTIONS" && (
        <Card className="border-border/80 shadow-sm">
          <CardContent className="p-0 overflow-x-auto">
            {redemptions.length === 0 ? (
              <div className="p-10 text-center text-sm text-muted-foreground">
                No OTP-verified membership redemptions recorded yet.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border/80 bg-muted/30 text-xs font-semibold text-muted-foreground uppercase">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Customer &amp; Membership</th>
                    <th className="py-3 px-4">Benefit Type</th>
                    <th className="py-3 px-4">Saved</th>
                    <th className="py-3 px-4">Transaction Ref</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {redemptions.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 px-4 text-xs text-muted-foreground whitespace-nowrap">
                        {formatDate(r.redeemedAt)}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-foreground">{r.customerName}</p>
                        <p className="text-xs font-mono text-muted-foreground">{r.membershipNumber}</p>
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant="info">{r.benefitType}</Badge>
                      </td>
                      <td className="py-3 px-4 font-bold text-emerald-700 font-mono">
                        -{formatCurrency(r.discountAmount)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-muted-foreground">
                        {r.billingTransactionId}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}

      {/* Create Plan Modal */}
      {showPlanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-card border border-border rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between">
              <h3 className="text-lg font-bold">Create Membership Plan</h3>
              <button type="button" onClick={() => setShowPlanModal(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreatePlan} className="flex-1 overflow-y-auto p-6 space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <Input label="Plan Name" required value={planName} onChange={(e) => setPlanName(e.target.value)} placeholder="Tukasa Gold Club" />
                <Input label="Code" required value={planCode} onChange={(e) => setPlanCode(e.target.value)} placeholder="GOLD365" />
              </div>
              <Input label="Description" value={planDescription} onChange={(e) => setPlanDescription(e.target.value)} placeholder="Annual privilege club..." />
              <div className="grid grid-cols-2 gap-3">
                <Input label="Price (₹)" type="number" min={0} required value={planPrice} onChange={(e) => setPlanPrice(Number(e.target.value))} />
                <Input label="Validity (Days)" type="number" min={1} required value={planValidityDays} onChange={(e) => setPlanValidityDays(Number(e.target.value))} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Discount Type</label>
                  <select value={planDiscountType} onChange={(e) => setPlanDiscountType(e.target.value as any)} className="w-full h-10 rounded-lg border border-input bg-background px-2 text-xs">
                    <option value="PERCENTAGE">Percentage (%)</option>
                    <option value="FLAT">Flat (₹)</option>
                    <option value="NONE">None</option>
                  </select>
                </div>
                <Input label="Discount Value" type="number" min={0} value={planDiscountValue} onChange={(e) => setPlanDiscountValue(Number(e.target.value))} disabled={planDiscountType === "NONE"} />
                <Input label="Max Cap / Visit" type="number" min={0} value={planMaxCap} onChange={(e) => setPlanMaxCap(e.target.value)} placeholder="Optional" />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Service Eligibility</label>
                <select value={planEligibilityMode} onChange={(e) => setPlanEligibilityMode(e.target.value as any)} className="w-full h-10 rounded-lg border border-input bg-background px-2 text-xs">
                  <option value="ALL">All Active Services Eligible</option>
                  <option value="INCLUDE">Only Selected Services Eligible</option>
                  <option value="EXCLUDE">All Except Excluded Services</option>
                </select>
              </div>

              {planEligibilityMode !== "ALL" && (
                <div className="border border-border rounded-lg p-2.5 space-y-2 text-xs">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      value={eligibilityServiceSearch}
                      onChange={(e) => setEligibilityServiceSearch(e.target.value)}
                      placeholder={`Search all ${servicesList.length} active services...`}
                      className="w-full h-8 rounded-md border border-input bg-background pl-8 pr-2.5 text-xs"
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Selected: {planSelectedServiceIds.length} • Showing{" "}
                    {
                      servicesList.filter((s) =>
                        s.name.toLowerCase().includes(eligibilityServiceSearch.trim().toLowerCase())
                      ).length
                    }{" "}
                    of {servicesList.length} services
                  </p>
                  <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                    {servicesList
                      .filter((s) =>
                        s.name.toLowerCase().includes(eligibilityServiceSearch.trim().toLowerCase())
                      )
                      .map((s) => (
                        <label key={s.id} className="flex items-center gap-2 py-0.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={planSelectedServiceIds.includes(s.id)}
                            onChange={(e) =>
                              setPlanSelectedServiceIds((prev) =>
                                e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)
                              )
                            }
                          />
                          <span>{s.name} ({formatCurrency(s.price)})</span>
                        </label>
                      ))}
                  </div>
                </div>
              )}

              <div className="border-t border-border pt-3 space-y-2">
                <label className="block text-xs font-semibold">Optional Free Service Allowance</label>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5 pointer-events-none" />
                  <input
                    type="text"
                    value={freeServiceSearch}
                    onChange={(e) => setFreeServiceSearch(e.target.value)}
                    placeholder={`Filter ${servicesList.length} services for free allowance...`}
                    className="w-full h-8 rounded-md border border-input bg-background pl-8 pr-2.5 text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select value={planFreeServiceId} onChange={(e) => setPlanFreeServiceId(e.target.value)} className="sm:col-span-1 h-9 rounded-lg border border-input bg-background px-2 text-xs">
                    <option value="">-- None --</option>
                    {servicesList
                      .filter(
                        (s) =>
                          s.id === planFreeServiceId ||
                          s.name.toLowerCase().includes(freeServiceSearch.trim().toLowerCase())
                      )
                      .map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                  </select>
                  <input type="number" min={1} value={planFreeServiceQty} onChange={(e) => setPlanFreeServiceQty(Number(e.target.value))} className="h-9 rounded-lg border border-input bg-background px-2 text-xs" placeholder="Qty" />
                  <select value={planFreeServicePeriod} onChange={(e) => setPlanFreeServicePeriod(e.target.value as any)} className="h-9 rounded-lg border border-input bg-background px-2 text-xs">
                    <option value="MONTHLY">Per Month</option>
                    <option value="TOTAL">Total</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowPlanModal(false)}>Cancel</Button>
                <Button type="submit" size="sm" isLoading={isSavingPlan}>Create Plan</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Subscribe Customer Modal */}
      {showSubscribeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between">
              <h3 className="text-lg font-bold">Subscribe Customer</h3>
              <button type="button" onClick={() => setShowSubscribeModal(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubscribeSubmit} className="p-6 space-y-4 text-sm">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold">Customer *</label>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-3 pointer-events-none" />
                  <input
                    type="text"
                    value={customerSearchQuery}
                    onChange={(e) => setCustomerSearchQuery(e.target.value)}
                    placeholder="Search customer by name or 10-digit phone..."
                    className="w-full h-9 rounded-lg border border-input bg-background pl-8 pr-3 text-xs"
                  />
                </div>
                {subCustomerId && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center justify-between gap-2">
                    <span className="font-medium truncate">Selected: {subCustomerLabel}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSubCustomerId("");
                        setSubCustomerLabel("");
                      }}
                      className="text-[11px] font-semibold text-emerald-700 hover:underline shrink-0"
                    >
                      Change
                    </button>
                  </div>
                )}
                <div className="max-h-36 overflow-y-auto rounded-lg border border-border divide-y divide-border/60 bg-background">
                  {isSearchingCustomers ? (
                    <div className="p-2.5 text-xs text-muted-foreground flex items-center gap-2">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Searching clients...</span>
                    </div>
                  ) : customersList.length === 0 ? (
                    <div className="p-2.5 text-xs text-muted-foreground">No matching customers found.</div>
                  ) : (
                    customersList.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSubCustomerId(c.id);
                          setSubCustomerLabel(`${c.name} (+91 ${c.phone})`);
                        }}
                        className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-muted/50 transition-colors ${
                          subCustomerId === c.id ? "bg-primary/10 font-semibold" : ""
                        }`}
                      >
                        <span className="truncate">{c.name}</span>
                        <span className="font-mono text-muted-foreground shrink-0">+91 {c.phone}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Membership Plan</label>
                <select required value={subPlanId} onChange={(e) => setSubPlanId(e.target.value)} className="w-full h-10 rounded-lg border border-input bg-background px-3 text-xs">
                  <option value="">-- Choose active plan --</option>
                  {plans.filter((p) => p.isActive).map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({formatCurrency(p.price)} / {p.validityDays}d)</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Payment Status</label>
                  <select value={subPaymentStatus} onChange={(e) => setSubPaymentStatus(e.target.value as any)} className="w-full h-10 rounded-lg border border-input bg-background px-2 text-xs">
                    <option value="PAID">Paid</option>
                    <option value="PARTIAL">Partial</option>
                    <option value="PENDING">Pending</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Payment Method</label>
                  <select value={subPaymentMethod} onChange={(e) => setSubPaymentMethod(e.target.value as any)} className="w-full h-10 rounded-lg border border-input bg-background px-2 text-xs">
                    <option value="UPI">UPI</option>
                    <option value="CASH">Cash</option>
                    <option value="CARD">Card</option>
                    <option value="ONLINE">Online</option>
                  </select>
                </div>
              </div>
              <Input label="Notes" value={subNotes} onChange={(e) => setSubNotes(e.target.value)} placeholder="Optional enrollment note" />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowSubscribeModal(false)}>Cancel</Button>
                <Button type="submit" size="sm" isLoading={isSubscribing}>Activate Membership</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Membership Profile Drawer */}
      {selectedMembershipId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-sm">
          <div className="w-full max-w-xl bg-card border-l border-border h-full flex flex-col shadow-2xl">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold font-mono">
                  {profileDetail?.membership?.membershipNumber || "Membership Profile"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {profileDetail?.membership?.planSnapshot?.name}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedMembershipId(null)}>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {isProfileLoading || !profileDetail ? (
                <p className="text-muted-foreground">Loading membership details...</p>
              ) : (
                <>
                  <div className="p-4 rounded-xl border border-border bg-muted/20 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm">{profileDetail.membership.customer?.name}</span>
                      {statusBadge(profileDetail.membership.status)}
                    </div>
                    <p className="text-muted-foreground">
                      Valid: {formatDate(profileDetail.membership.startDate)} →{" "}
                      {formatDate(profileDetail.membership.expiryDate)}
                    </p>
                    <p>
                      Total Saved:{" "}
                      <strong className="text-emerald-700">
                        {formatCurrency(profileDetail.membership.totalSavings)}
                      </strong>{" "}
                      ({profileDetail.membership.redemptionCount} redemptions)
                    </p>
                    <div className="flex flex-wrap gap-2 pt-2">
                      {profileDetail.membership.status === "ACTIVE" && (
                        <Button size="sm" variant="outline" onClick={() => handleMembershipAction(selectedMembershipId, "SUSPEND")} className="h-8 text-xs gap-1">
                          <PauseCircle className="h-3.5 w-3.5" /> Suspend
                        </Button>
                      )}
                      {profileDetail.membership.status === "SUSPENDED" && (
                        <Button size="sm" variant="outline" onClick={() => handleMembershipAction(selectedMembershipId, "REACTIVATE")} className="h-8 text-xs gap-1">
                          <PlayCircle className="h-3.5 w-3.5" /> Reactivate
                        </Button>
                      )}
                      {profileDetail.membership.status !== "CANCELLED" && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => handleMembershipAction(selectedMembershipId, "RENEW")} className="h-8 text-xs gap-1">
                            <RotateCcw className="h-3.5 w-3.5" /> Renew
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => handleMembershipAction(selectedMembershipId, "CANCEL")} className="h-8 text-xs text-rose-700 border-rose-200 gap-1">
                            <XCircle className="h-3.5 w-3.5" /> Cancel
                          </Button>
                        </>
                      )}
                    </div>
                  </div>

                  <div>
                    <h4 className="font-bold text-sm mb-2">Redemption History</h4>
                    {profileDetail.redemptions.length === 0 ? (
                      <p className="text-muted-foreground">No redemptions yet.</p>
                    ) : (
                      <div className="space-y-2">
                        {profileDetail.redemptions.map((r: any) => (
                          <div key={r.id} className="p-3 rounded-lg border border-border flex justify-between">
                            <div>
                              <p className="font-semibold">{r.benefitType} {r.invoiceNumber ? `• ${r.invoiceNumber}` : ""}</p>
                              <p className="text-muted-foreground">{formatDate(r.redeemedAt)} • Tx: {r.billingTransactionId}</p>
                            </div>
                            <span className="font-bold text-emerald-700">-{formatCurrency(r.discountAmount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <h4 className="font-bold text-sm mb-2">OTP Verification Audit Log</h4>
                    {profileDetail.otpAudit.length === 0 ? (
                      <p className="text-muted-foreground">No OTP requests recorded.</p>
                    ) : (
                      <div className="space-y-2">
                        {profileDetail.otpAudit.map((o: any) => (
                          <div key={o.id} className="p-2.5 rounded-lg border border-border">
                            <div className="flex justify-between font-medium">
                              <span className="font-mono">{o.billingTransactionId}</span>
                              <Badge variant="outline">{o.status}</Badge>
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-1">
                              Attempts: {o.attempts} • Mode: {o.deliveryMode} • Events:{" "}
                              {(o.auditLog || []).map((e: any) => e.event).join(" → ")}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
