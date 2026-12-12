"use client";

import { useState, useEffect, useCallback, useId, useRef } from "react";
import Link from "next/link";
import {
  Users,
  Search,
  UserPlus,
  RefreshCw,
  Phone,
  Mail,
  Calendar,
  AlertCircle,
  X,
  Edit2,
  Receipt,
  MessageSquare,
  CheckCircle2,
  Clock,
  Sparkles,
  ChevronRight,
  UserCheck,
  ShieldAlert,
  ShieldCheck,
  History,
  UploadCloud,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency, formatDate } from "@/lib/utils";
import { ContactImportModal } from "@/components/crm/contact-import-modal";
import { SegmentsView } from "@/components/crm/segments-view";

interface CustomerListItem {
  id: string;
  name: string;
  phone: string;
  email: string;
  gender: string;
  address: string;
  notes: string;
  tags: string[];
  status: "ACTIVE" | "INACTIVE" | "VIP" | "BLOCKED";
  whatsappConsent: "CONSENTED" | "OPTED_OUT" | "PENDING";
  totalVisits: number;
  totalSpend: number;
  lastVisitAt: string | null;
  createdAt: string;
}

interface AppointmentHistoryItem {
  id: string;
  reference: string;
  serviceName: string;
  serviceCategory: string;
  staffName: string;
  date: string;
  time: string;
  endTime: string;
  price: number;
  status: string;
  notes: string;
}

interface InvoiceHistoryItem {
  id: string;
  invoiceNumber: string;
  total: number;
  paidAmount?: number;
  balanceAmount?: number;
  paymentStatus: string;
  paymentMethod: string;
  itemsCount: number;
  paidAt: string | null;
  createdAt: string;
}

interface ConsentAuditEntryItem {
  previousStatus: "CONSENTED" | "OPTED_OUT" | "PENDING";
  newStatus: "CONSENTED" | "OPTED_OUT" | "PENDING";
  source: string;
  evidenceType?: string;
  referenceId?: string;
  notes?: string;
  verifiedVerbalDetails?: {
    verifiedBy: string;
    verifiedAt?: string;
    context: string;
  };
  performedBy: string;
  performedByName?: string;
  timestamp: string | null;
}

interface ConsentEvidenceItem {
  evidenceType: string;
  referenceId: string;
  notes?: string;
  recordedBy?: string;
  verifiedVerbalDetails?: {
    verifiedBy: string;
    verifiedAt?: string;
    context: string;
  };
  recordedAt?: string;
}

interface CustomerProfileDetail extends CustomerListItem {
  updatedAt?: string;
  whatsappConsentUpdatedAt?: string | null;
  whatsappConsentSource?: string;
  consentEvidence?: ConsentEvidenceItem | null;
  consentAuditLog?: ConsentAuditEntryItem[];
}

interface PaginationData {
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
}

export function CustomersView({ userRole }: { userRole?: string }) {
  const [customers, setCustomers] = useState<CustomerListItem[]>([]);
  const [pagination, setPagination] = useState<PaginationData>({
    page: 1,
    limit: 15,
    totalCount: 0,
    totalPages: 1,
  });
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [isLoading, setIsLoading] = useState(true);

  // Selected Profile state
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [profileData, setProfileData] = useState<CustomerProfileDetail | null>(null);
  const [appointmentHistory, setAppointmentHistory] = useState<AppointmentHistoryItem[]>([]);
  const [invoiceHistory, setInvoiceHistory] = useState<InvoiceHistoryItem[]>([]);
  const [membershipHistory, setMembershipHistory] = useState<
    Array<{
      id: string;
      membershipNumber: string;
      planName: string;
      status: string;
      startDate: string;
      expiryDate: string;
      totalSavings: number;
      redemptionCount: number;
    }>
  >([]);
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [profileTab, setProfileTab] = useState<"APPOINTMENTS" | "INVOICES" | "MEMBERSHIPS" | "NOTES" | "CONSENT">("APPOINTMENTS");

  // Inline notes save
  const [editableNotes, setEditableNotes] = useState("");
  const [isSavingNotes, setIsSavingNotes] = useState(false);
  const [notesSaveMsg, setNotesSaveMsg] = useState<string | null>(null);

  // OWNER-only Consent Management Modal state
  const [showConsentModal, setShowConsentModal] = useState(false);
  const [consentTargetStatus, setConsentTargetStatus] = useState<"CONSENTED" | "OPTED_OUT" | "PENDING">("CONSENTED");
  const [consentEvidenceType, setConsentEvidenceType] = useState<
    "WRITTEN_FORM" | "DIGITAL_CHECKBOX" | "INBOUND_KEYWORD" | "VERIFIED_VERBAL"
  >("WRITTEN_FORM");
  const [consentReferenceId, setConsentReferenceId] = useState("");
  const [consentNotes, setConsentNotes] = useState("");
  const [consentVerifiedBy, setConsentVerifiedBy] = useState("");
  const [consentVerbalContext, setConsentVerbalContext] = useState("");
  const [consentConfirmOptOutOverride, setConsentConfirmOptOutOverride] = useState(false);
  const [isUpdatingConsent, setIsUpdatingConsent] = useState(false);
  const [consentFormError, setConsentFormError] = useState<string | null>(null);
  const [consentSuccessMsg, setConsentSuccessMsg] = useState<string | null>(null);

  // Add / Edit Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showSegmentsModal, setShowSegmentsModal] = useState(false);
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);

  // Form Fields
  const [formName, setFormName] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formGender, setFormGender] = useState("PREFER_NOT_TO_SAY");
  const [formAddress, setFormAddress] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formStatus, setFormStatus] = useState<"ACTIVE" | "INACTIVE" | "VIP" | "BLOCKED">("ACTIVE");
  const [formWhatsappConsent, setFormWhatsappConsent] = useState<"CONSENTED" | "OPTED_OUT" | "PENDING">("PENDING");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isStaffOnly = userRole === "STAFF";
  const isOwner = userRole === "OWNER";

  const fetchCustomers = useCallback(
    async (pageToLoad = 1, searchQuery = search, status = statusFilter) => {
      try {
        setIsLoading(true);
        const params = new URLSearchParams({
          page: pageToLoad.toString(),
          limit: "15",
          search: searchQuery,
          status,
        });

        const res = await fetch(`/api/crm/customers?${params.toString()}`);
        const json = await res.json();

        if (json.success && json.data) {
          setCustomers(json.data.customers);
          setPagination(json.data.pagination);
        }
      } catch (err) {
        console.error("Failed to fetch customers:", err);
      } finally {
        setIsLoading(false);
      }
    },
    [search, statusFilter]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchCustomers(1, search, statusFilter);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, statusFilter, fetchCustomers]);

  const consentDialogRef = useRef<HTMLDialogElement | null>(null);
  const consentStatusFieldId = useId();
  const consentEvidenceTypeId = useId();
  const consentRefFieldId = useId();
  const consentVerifiedById = useId();
  const consentVerbalCtxId = useId();
  const consentNotesFieldId = useId();
  const consentDialogTitleId = useId();

  useEffect(() => {
    const dialog = consentDialogRef.current;
    if (!dialog) return;
    if (showConsentModal) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [showConsentModal]);

  const openConsentModal = () => {
    if (!profileData || !isOwner) return;
    setConsentFormError(null);
    setConsentSuccessMsg(null);
    setConsentConfirmOptOutOverride(false);
    // Default target: if currently CONSENTED allow switching to OPTED_OUT; otherwise CONSENTED
    setConsentTargetStatus(profileData.whatsappConsent === "CONSENTED" ? "OPTED_OUT" : "CONSENTED");
    setConsentEvidenceType("WRITTEN_FORM");
    setConsentReferenceId("");
    setConsentNotes("");
    setConsentVerifiedBy("");
    setConsentVerbalContext("");
    setShowConsentModal(true);
  };

  const handleConsentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileData || !isOwner) return;
    setConsentFormError(null);

    if (profileData.whatsappConsent === "OPTED_OUT" && consentTargetStatus === "PENDING") {
      setConsentFormError(
        "OPTED_OUT customers cannot be reset to PENDING. Explicit re-opt-in evidence is required."
      );
      return;
    }

    if (consentTargetStatus === "CONSENTED") {
      if (!consentReferenceId.trim()) {
        setConsentFormError(
          "Reference ID (form number, receipt reference, or message ID) is required."
        );
        return;
      }
      if (consentEvidenceType === "VERIFIED_VERBAL") {
        if (!consentVerifiedBy.trim() || !consentVerbalContext.trim()) {
          setConsentFormError(
            "Verified By attribution and operational context are required for VERIFIED_VERBAL consent."
          );
          return;
        }
      }
      if (profileData.whatsappConsent === "OPTED_OUT" && !consentConfirmOptOutOverride) {
        setConsentFormError(
          "Please confirm that this opted-out customer provided fresh, explicit opt-in evidence."
        );
        return;
      }
    }

    try {
      setIsUpdatingConsent(true);
      const payload: Record<string, any> = {
        status: consentTargetStatus,
        notes: consentNotes.trim() || undefined,
      };

      if (consentTargetStatus === "CONSENTED") {
        payload.evidenceType = consentEvidenceType;
        payload.referenceId = consentReferenceId.trim();
        if (consentEvidenceType === "VERIFIED_VERBAL") {
          payload.verifiedVerbalDetails = {
            verifiedBy: consentVerifiedBy.trim(),
            context: consentVerbalContext.trim(),
          };
        }
      }

      const res = await fetch(`/api/crm/customers/${profileData.id}/consent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        setConsentFormError(json?.error?.message || "Failed to update WhatsApp consent");
        return;
      }

      const updated = json.data;
      setProfileData({
        ...profileData,
        whatsappConsent: updated.whatsappConsent,
        whatsappConsentUpdatedAt: updated.whatsappConsentUpdatedAt,
        whatsappConsentSource: updated.whatsappConsentSource,
        consentEvidence: updated.consentEvidence || null,
        consentAuditLog: (updated.consentAuditLog || []).map((entry: any) => ({
          ...entry,
          timestamp: entry.timestamp ? new Date(entry.timestamp).toISOString() : null,
        })),
      });
      setConsentSuccessMsg(
        updated.message || `WhatsApp consent updated to ${updated.whatsappConsent}.`
      );
      setShowConsentModal(false);
      setProfileTab("CONSENT");
      fetchCustomers(pagination.page);
    } catch (err: any) {
      setConsentFormError(err?.message || "Network error updating consent status");
    } finally {
      setIsUpdatingConsent(false);
    }
  };

  // Fetch full customer profile & histories
  const openCustomerProfile = async (id: string) => {
    try {
      setSelectedCustomerId(id);
      setIsProfileLoading(true);
      setProfileTab("APPOINTMENTS");
      setNotesSaveMsg(null);
      setConsentSuccessMsg(null);

      const res = await fetch(`/api/crm/customers/${id}`);
      const json = await res.json();

      if (json.success && json.data) {
        setProfileData(json.data.customer);
        setAppointmentHistory(json.data.appointments || []);
        setInvoiceHistory(json.data.invoices || []);
        setMembershipHistory(json.data.memberships || []);
        setEditableNotes(json.data.customer.notes || "");
      }
    } catch (err) {
      console.error("Failed to load customer profile:", err);
    } finally {
      setIsProfileLoading(false);
    }
  };

  const handleSaveInlineNotes = async () => {
    if (!selectedCustomerId) return;
    try {
      setIsSavingNotes(true);
      setNotesSaveMsg(null);
      const res = await fetch(`/api/crm/customers/${selectedCustomerId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: editableNotes.trim() }),
      });
      const json = await res.json();
      if (res.ok) {
        setNotesSaveMsg("Client notes saved successfully.");
        if (profileData) {
          setProfileData({ ...profileData, notes: editableNotes.trim() });
        }
        fetchCustomers(pagination.page);
      }
    } catch (err: any) {
      console.error("Failed to save notes:", err);
    } finally {
      setIsSavingNotes(false);
    }
  };

  const openEditModal = (c: CustomerListItem) => {
    setEditingCustomerId(c.id);
    setFormName(c.name);
    setFormPhone(c.phone);
    setFormEmail(c.email || "");
    setFormGender(c.gender || "PREFER_NOT_TO_SAY");
    setFormAddress(c.address || "");
    setFormNotes(c.notes || "");
    setFormStatus(c.status || "ACTIVE");
    setFormWhatsappConsent(c.whatsappConsent || "PENDING");
    setFormError(null);
    setShowEditModal(true);
  };

  const openAddModal = () => {
    setFormName("");
    setFormPhone("");
    setFormEmail("");
    setFormGender("PREFER_NOT_TO_SAY");
    setFormAddress("");
    setFormNotes("");
    setFormStatus("ACTIVE");
    setFormWhatsappConsent("PENDING");
    setFormError(null);
    setShowAddModal(true);
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formName.trim() || !formPhone.trim()) {
      setFormError("Customer name and 10-digit mobile number are required.");
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await fetch("/api/crm/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formName.trim(),
          phone: formPhone.trim(),
          email: formEmail.trim() || undefined,
          gender: formGender,
          address: formAddress.trim() || undefined,
          notes: formNotes.trim() || undefined,
          status: formStatus,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setFormError(json?.error?.message || "Failed to create customer");
        setIsSubmitting(false);
        return;
      }

      setShowAddModal(false);
      fetchCustomers(1);
    } catch (err: any) {
      setFormError(err.message || "Failed to create customer");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomerId) return;
    setFormError(null);

    try {
      setIsSubmitting(true);
      const res = await fetch(`/api/crm/customers/${editingCustomerId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formName.trim(),
          phone: formPhone.trim(),
          email: formEmail.trim() || undefined,
          gender: formGender,
          address: formAddress.trim() || undefined,
          notes: formNotes.trim() || undefined,
          status: formStatus,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setFormError(json?.error?.message || "Failed to update customer");
        setIsSubmitting(false);
        return;
      }

      setShowEditModal(false);
      fetchCustomers(pagination.page);

      if (selectedCustomerId === editingCustomerId) {
        openCustomerProfile(editingCustomerId);
      }
    } catch (err: any) {
      setFormError(err.message || "Failed to update customer");
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "VIP":
        return <Badge variant="default" className="bg-salon-gold text-salon-dark font-bold">★ VIP</Badge>;
      case "ACTIVE":
        return <Badge variant="success">Active</Badge>;
      case "INACTIVE":
        return <Badge variant="outline">Inactive</Badge>;
      case "BLOCKED":
        return <Badge variant="danger">Blocked</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getWhatsappConsentBadge = (consent: string) => {
    switch (consent) {
      case "CONSENTED":
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
            <CheckCircle2 className="h-3 w-3" />
            <span>WA Subscribed</span>
          </span>
        );
      case "OPTED_OUT":
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
            <X className="h-3 w-3" />
            <span>Opted Out</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
            <Clock className="h-3 w-3" />
            <span>Pending Consent</span>
          </span>
        );
    }
  };

  const addGenderSelectId = useId();
  const addStatusSelectId = useId();
  const addConsentSelectId = useId();
  const editGenderSelectId = useId();
  const editStatusSelectId = useId();
  const editConsentSelectId = useId();

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Customer Directory
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Browse clients, view visit & billing histories, manage notes, and track WhatsApp consent. Total:{" "}
            <span className="font-semibold text-foreground">{pagination.totalCount}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchCustomers(1)}
            isLoading={isLoading}
            className="gap-1.5 h-10"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Refresh</span>
          </Button>

          {isOwner && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowSegmentsModal(true)}
                className="gap-1.5 text-xs h-10"
              >
                <Users className="h-4 w-4 text-primary" />
                <span>Audience Segments</span>
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowImportModal(true)}
                className="gap-1.5 text-xs h-10"
              >
                <UploadCloud className="h-4 w-4 text-emerald-600" />
                <span>Import Contacts</span>
              </Button>
            </>
          )}

          {!isStaffOnly && (
            <Button
              size="default"
              variant="default"
              onClick={openAddModal}
              className="gap-2 h-10 shadow-sm"
            >
              <UserPlus className="h-4 w-4" />
              <span>Add Customer</span>
            </Button>
          )}
        </div>
      </div>

      {/* Search and Filters Bar */}
      <Card className="border-border/80">
        <CardContent className="p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative flex-1 w-full">
            <Search className="absolute left-3.5 top-3.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              aria-label="Search by customer name or 10-digit mobile number"
              placeholder="Search by customer name or 10-digit mobile number..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10 h-11 text-sm bg-background"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <select
              aria-label="Filter by customer status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-11 px-3.5 rounded-lg border border-input bg-card text-foreground text-sm font-medium shadow-sm w-full sm:w-auto"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active Clients</option>
              <option value="VIP">VIP Clients</option>
              <option value="INACTIVE">Inactive</option>
              <option value="BLOCKED">Blocked</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Main Customers List Card */}
      <Card className="border-border/80 shadow-sm">
        <CardHeader className="border-b border-border/70 flex flex-row items-center justify-between pb-4">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-primary" />
            <CardTitle className="text-lg font-bold">Salon Clients</CardTitle>
          </div>
          <span className="text-xs text-muted-foreground font-medium">
            Page {pagination.page} of {pagination.totalPages}
          </span>
        </CardHeader>

        <CardContent className="p-0">
          {customers.length === 0 ? (
            <div className="text-center py-12 px-4">
              <Users className="mx-auto h-12 w-12 text-muted-foreground mb-3 opacity-40" />
              <h4 className="font-semibold text-base text-foreground">
                No customer records found
              </h4>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                {search
                  ? `No clients matched "${search}". Try searching by a different name or mobile number.`
                  : "No customer records registered yet. Click 'Add Customer' to create the first client."}
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-border/60">
                {customers.map((c) => (
                  <div
                    key={`mob-${c.id}`}
                    className="p-4 space-y-2.5 cursor-pointer hover:bg-muted/20 transition-colors"
                    onClick={() => openCustomerProfile(c.id)}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="font-semibold text-sm text-foreground min-w-0 truncate" title={c.name}>
                            {c.name}
                          </p>
                          {c.status === "VIP" && (
                            <span className="shrink-0 text-[10px] font-bold text-salon-gold bg-salon-dark px-1.5 py-0.5 rounded">
                              VIP
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-xs text-muted-foreground mt-0.5">
                          +91 {c.phone}
                        </p>
                      </div>
                      <div className="shrink-0">{getStatusBadge(c.status)}</div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>{getWhatsappConsentBadge(c.whatsappConsent)}</div>
                      <div className="text-muted-foreground">
                        <span className="font-semibold text-foreground">{c.totalVisits}</span> visits •{" "}
                        <span className="font-semibold text-foreground">{formatCurrency(c.totalSpend)}</span>
                      </div>
                    </div>

                    <div
                      className="flex items-center justify-between gap-2 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-[11px] text-muted-foreground">
                        Last visit: {c.lastVisitAt ? formatDate(c.lastVisitAt) : "Never"}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-9 px-3 text-xs text-primary"
                          onClick={() => openCustomerProfile(c.id)}
                        >
                          <span>Profile</span>
                          <ChevronRight className="h-3.5 w-3.5 ml-1" />
                        </Button>
                        {!isStaffOnly && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-9 w-9 p-0 text-muted-foreground hover:text-foreground"
                            onClick={() => openEditModal(c)}
                            aria-label={`Edit ${c.name}`}
                          >
                            <Edit2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-label="Customer directory table"
                className="hidden md:block overflow-x-auto"
              >
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border/80 bg-muted/30 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    <th className="py-3.5 px-4 md:px-6">Customer Name</th>
                    <th className="py-3.5 px-4 md:px-6">Mobile Phone</th>
                    <th className="py-3.5 px-4 md:px-6">Status</th>
                    <th className="py-3.5 px-4 md:px-6">WhatsApp</th>
                    <th className="py-3.5 px-4 md:px-6">Visits</th>
                    <th className="py-3.5 px-4 md:px-6">Total Spend</th>
                    <th className="py-3.5 px-4 md:px-6">Last Visit</th>
                    <th className="py-3.5 px-4 md:px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 text-sm">
                  {customers.map((c) => (
                    <tr
                      key={c.id}
                      className="hover:bg-muted/30 transition-colors group cursor-pointer"
                      onClick={() => openCustomerProfile(c.id)}
                    >
                      <td className="py-4 px-4 md:px-6">
                        <div className="flex items-center gap-2">
                          <p className="font-semibold text-foreground group-hover:text-primary transition-colors">
                            {c.name}
                          </p>
                          {c.status === "VIP" && (
                            <span className="text-[10px] font-bold text-salon-gold bg-salon-dark px-1.5 py-0.5 rounded">
                              VIP
                            </span>
                          )}
                        </div>
                        {c.email && (
                          <p className="text-xs text-muted-foreground">{c.email}</p>
                        )}
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-mono text-xs font-medium text-foreground">
                          <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                          <span>+91 {c.phone}</span>
                        </div>
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                        {getStatusBadge(c.status)}
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                        {getWhatsappConsentBadge(c.whatsappConsent)}
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap font-medium text-foreground">
                        {c.totalVisits} visits
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap font-semibold text-foreground">
                        {formatCurrency(c.totalSpend)}
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap text-xs text-muted-foreground">
                        {c.lastVisitAt ? formatDate(c.lastVisitAt) : "Never"}
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-9 px-2.5 text-xs text-primary"
                            onClick={() => openCustomerProfile(c.id)}
                          >
                            <span>Profile</span>
                            <ChevronRight className="h-3.5 w-3.5 ml-1" />
                          </Button>

                          {!isStaffOnly && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-9 w-9 p-0 text-muted-foreground hover:text-foreground"
                              onClick={() => openEditModal(c)}
                              title="Edit Customer"
                              aria-label={`Edit ${c.name}`}
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <Button
            variant="outline"
            size="sm"
            disabled={pagination.page <= 1}
            onClick={() => fetchCustomers(pagination.page - 1)}
          >
            Previous
          </Button>
          <span className="text-xs text-muted-foreground">
            Showing {(pagination.page - 1) * pagination.limit + 1} to{" "}
            {Math.min(pagination.page * pagination.limit, pagination.totalCount)} of{" "}
            {pagination.totalCount}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => fetchCustomers(pagination.page + 1)}
          >
            Next
          </Button>
        </div>
      )}

      {/* Slide-Over / Full Customer Profile Drawer */}
      {selectedCustomerId && (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="h-full w-full max-w-2xl bg-card border-l border-border p-6 shadow-2xl overflow-y-auto flex flex-col justify-between">
            <div className="space-y-6">
              {/* Drawer Header */}
              <div className="flex items-start justify-between border-b border-border/80 pb-4">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center font-bold text-lg">
                    {profileData?.name ? profileData.name.charAt(0) : "C"}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-xl font-bold text-foreground">
                        {profileData?.name || "Customer Profile"}
                      </h3>
                      {profileData && getStatusBadge(profileData.status)}
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                      <span className="font-mono text-foreground font-medium">
                        +91 {profileData?.phone}
                      </span>
                      {profileData?.whatsappConsent && (
                        <span>• {getWhatsappConsentBadge(profileData.whatsappConsent)}</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {!isStaffOnly && profileData && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openEditModal(profileData)}
                      className="h-9 px-3 text-xs gap-1"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedCustomerId(null)}
                    className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-muted"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {isProfileLoading ? (
                <div className="py-16 text-center text-muted-foreground text-sm">
                  Loading customer history...
                </div>
              ) : (
                <>
                  {/* Summary Metric Cards */}
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-border bg-muted/20 p-3 text-center">
                      <p className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Total Visits
                      </p>
                      <p className="text-xl font-bold text-foreground mt-0.5">
                        {profileData?.totalVisits || 0}
                      </p>
                    </div>

                    <div className="rounded-xl border border-border bg-muted/20 p-3 text-center">
                      <p className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Total Spend
                      </p>
                      <p className="text-xl font-bold text-foreground mt-0.5">
                        {formatCurrency(profileData?.totalSpend || 0)}
                      </p>
                    </div>

                    <div className="rounded-xl border border-border bg-muted/20 p-3 text-center">
                      <p className="text-[11px] font-semibold uppercase text-muted-foreground">
                        Last Visit
                      </p>
                      <p className="text-xs font-semibold text-foreground mt-1.5">
                        {profileData?.lastVisitAt ? formatDate(profileData.lastVisitAt) : "None yet"}
                      </p>
                    </div>
                  </div>

                  {/* Contact & Location details */}
                  <div className="rounded-xl border border-border/80 bg-card p-4 space-y-2 text-xs">
                    {profileData?.email && (
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <Mail className="h-4 w-4 text-foreground" />
                        <span className="text-foreground">{profileData.email}</span>
                      </div>
                    )}
                    {profileData?.address && (
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <span className="font-semibold text-foreground">Address:</span>
                        <span>{profileData.address}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <span className="font-semibold text-foreground">Member Since:</span>
                      <span>{profileData?.createdAt ? formatDate(profileData.createdAt) : "Recently"}</span>
                    </div>
                  </div>

                  {/* WhatsApp Marketing Consent & Compliance Summary */}
                  {profileData && (
                    <div className="rounded-xl border border-border/80 bg-muted/20 p-4 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
                          <span className="font-semibold text-foreground">
                            WhatsApp Marketing Consent
                          </span>
                          {getWhatsappConsentBadge(profileData.whatsappConsent)}
                        </div>
                        {isOwner && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={openConsentModal}
                            className="h-9 px-3 text-xs gap-1.5"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>Manage Consent</span>
                          </Button>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                        <span>
                          Source:{" "}
                          <span className="font-medium text-foreground">
                            {profileData.whatsappConsentSource || "CRM_MANUAL"}
                          </span>
                        </span>
                        {profileData.whatsappConsentUpdatedAt && (
                          <span>
                            Updated:{" "}
                            <span className="font-medium text-foreground">
                              {formatDate(profileData.whatsappConsentUpdatedAt)}
                            </span>
                          </span>
                        )}
                        {profileData.consentEvidence?.referenceId && (
                          <span>
                            Evidence Ref:{" "}
                            <span className="font-mono font-medium text-foreground">
                              {profileData.consentEvidence.evidenceType} ({profileData.consentEvidence.referenceId})
                            </span>
                          </span>
                        )}
                      </div>

                      {!isOwner && (
                        <p className="text-[11px] text-muted-foreground">
                          Only the Salon Owner can grant or modify WhatsApp marketing consent.
                        </p>
                      )}

                      {consentSuccessMsg && (
                        <div
                          role="status"
                          aria-live="polite"
                          className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] font-medium text-emerald-800"
                        >
                          {consentSuccessMsg}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tabs: Appointments / Invoices / Notes / Consent */}
                  <div className="flex flex-wrap items-center gap-1 border-b border-border/80 pb-2">
                    <button
                      type="button"
                      onClick={() => setProfileTab("APPOINTMENTS")}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                        profileTab === "APPOINTMENTS"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      Appointments ({appointmentHistory.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProfileTab("INVOICES")}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                        profileTab === "INVOICES"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      Invoices ({invoiceHistory.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProfileTab("MEMBERSHIPS")}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                        profileTab === "MEMBERSHIPS"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      Memberships ({membershipHistory.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProfileTab("NOTES")}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                        profileTab === "NOTES"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      Client Notes
                    </button>
                    <button
                      type="button"
                      onClick={() => setProfileTab("CONSENT")}
                      className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 ${
                        profileTab === "CONSENT"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      <History className="h-3.5 w-3.5" />
                      <span>Consent &amp; Audit ({profileData?.consentAuditLog?.length || 0})</span>
                    </button>
                  </div>

                  {/* Tab 1: Appointments History */}
                  {profileTab === "APPOINTMENTS" && (
                    <div className="space-y-3">
                      {appointmentHistory.length === 0 ? (
                        <div className="text-center py-8 text-xs text-muted-foreground">
                          No previous appointments recorded for this client.
                        </div>
                      ) : (
                        appointmentHistory.map((apt) => (
                          <div
                            key={apt.id}
                            className="rounded-xl border border-border/70 p-3.5 flex items-center justify-between text-xs hover:border-primary/40 transition-colors"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-foreground text-sm">
                                  {apt.serviceName}
                                </span>
                                <Badge variant="outline" className="text-[10px]">
                                  {apt.status}
                                </Badge>
                              </div>
                              <p className="text-muted-foreground">
                                Stylist: <span className="text-foreground">{apt.staffName}</span> •{" "}
                                {formatDate(apt.date)} at {apt.time}
                              </p>
                              <span className="font-mono text-[10px] text-muted-foreground">
                                Ref: {apt.reference}
                              </span>
                            </div>

                            <div className="text-right">
                              <span className="font-bold text-foreground text-sm">
                                {formatCurrency(apt.price)}
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* Tab 2: Invoice History */}
                  {profileTab === "INVOICES" && (
                    <div className="space-y-3">
                      {invoiceHistory.length === 0 ? (
                        <div className="text-center py-8 text-xs text-muted-foreground">
                          No billing invoices generated for this client yet.
                        </div>
                      ) : (
                        invoiceHistory.map((inv) => (
                          <div
                            key={inv.id}
                            className="rounded-xl border border-border/70 p-3.5 flex items-center justify-between text-xs hover:border-primary/40 transition-colors"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-foreground">
                                  {inv.invoiceNumber}
                                </span>
                                <Badge
                                  variant={
                                    inv.paymentStatus === "PAID"
                                      ? "success"
                                      : inv.paymentStatus === "PARTIALLY_PAID"
                                      ? "warning"
                                      : "danger"
                                  }
                                  className="text-[10px]"
                                >
                                  {inv.paymentStatus}
                                </Badge>
                              </div>
                              <p className="text-muted-foreground">
                                {formatDate(inv.createdAt)} • Mode: {inv.paymentMethod}
                              </p>
                            </div>

                            <div className="text-right space-y-0.5">
                              <span className="font-bold text-foreground text-sm block">
                                {formatCurrency(inv.total)}
                              </span>
                              {inv.balanceAmount && inv.balanceAmount > 0 ? (
                                <span className="text-[11px] font-semibold text-rose-600 block">
                                  Due: {formatCurrency(inv.balanceAmount)}
                                </span>
                              ) : null}
                              <Link
                                href={`/invoices?search=${encodeURIComponent(inv.invoiceNumber)}`}
                                className="text-[10px] text-primary hover:underline font-medium inline-block"
                              >
                                View in Billing &rarr;
                              </Link>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* Tab 2B: Customer Memberships */}
                  {profileTab === "MEMBERSHIPS" && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">
                          Subscriptions &amp; lifetime membership savings
                        </span>
                        <Link
                          href="/memberships"
                          className="text-xs font-semibold text-primary hover:underline"
                        >
                          Manage in Memberships &rarr;
                        </Link>
                      </div>
                      {membershipHistory.length === 0 ? (
                        <div className="text-center py-8 text-xs text-muted-foreground">
                          This client does not have any memberships yet.
                        </div>
                      ) : (
                        membershipHistory.map((m) => (
                          <div
                            key={m.id}
                            className="rounded-xl border border-border/70 p-3.5 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-bold text-foreground truncate">
                                  {m.membershipNumber}
                                </span>
                                <Badge variant={m.status === "ACTIVE" ? "success" : "secondary"} className="text-[10px] shrink-0">
                                  {m.status}
                                </Badge>
                              </div>
                              <p className="font-medium text-foreground truncate">{m.planName}</p>
                              <p className="text-muted-foreground">
                                {formatDate(m.startDate)} → {formatDate(m.expiryDate)} ({m.redemptionCount} uses)
                              </p>
                            </div>
                            <div className="text-right">
                              <span className="block text-[11px] text-muted-foreground">Saved</span>
                              <span className="font-bold text-emerald-700 text-sm">
                                {formatCurrency(m.totalSavings)}
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* Tab 3: Customer Notes */}
                  {profileTab === "NOTES" && (
                    <div className="space-y-3">
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Record styling preferences, scalp/skin sensitivities, color formulas, or personalized customer notes.
                      </p>
                      <textarea
                        rows={6}
                        value={editableNotes}
                        onChange={(e) => setEditableNotes(e.target.value)}
                        placeholder="e.g. Prefers ammonia-free hair color. Mild allergic sensitivity to certain eucalyptus oils..."
                        className="w-full rounded-xl border border-input bg-card p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                      {notesSaveMsg && (
                        <p className="text-xs text-emerald-600 font-medium">
                          {notesSaveMsg}
                        </p>
                      )}
                      <Button
                        size="sm"
                        variant="default"
                        isLoading={isSavingNotes}
                        onClick={handleSaveInlineNotes}
                        className="text-xs"
                      >
                        Save Notes
                      </Button>
                    </div>
                  )}

                  {/* Tab 4: Consent Evidence & Audit Trail */}
                  {profileTab === "CONSENT" && (
                    <div className="space-y-4">
                      {profileData?.consentEvidence && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 text-xs space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-emerald-900">
                              Active Consent Evidence
                            </span>
                            <Badge variant="success" className="text-[10px]">
                              {profileData.consentEvidence.evidenceType}
                            </Badge>
                          </div>
                          <p className="text-muted-foreground">
                            Reference ID:{" "}
                            <span className="font-mono font-semibold text-foreground">
                              {profileData.consentEvidence.referenceId}
                            </span>
                          </p>
                          {profileData.consentEvidence.verifiedVerbalDetails && (
                            <p className="text-muted-foreground">
                              Verified By:{" "}
                              <span className="text-foreground font-medium">
                                {profileData.consentEvidence.verifiedVerbalDetails.verifiedBy}
                              </span>{" "}
                              — {profileData.consentEvidence.verifiedVerbalDetails.context}
                            </p>
                          )}
                          {profileData.consentEvidence.notes && (
                            <p className="text-muted-foreground">
                              Notes: {profileData.consentEvidence.notes}
                            </p>
                          )}
                          {profileData.consentEvidence.recordedAt && (
                            <p className="text-[11px] text-muted-foreground">
                              Recorded At: {new Date(profileData.consentEvidence.recordedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                            </p>
                          )}
                        </div>
                      )}

                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                            Consent Change Audit Trail
                          </h4>
                          {isOwner && profileData && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={openConsentModal}
                              className="h-7 px-2.5 text-[11px]"
                            >
                              Update Consent
                            </Button>
                          )}
                        </div>

                        {!profileData?.consentAuditLog ||
                        profileData.consentAuditLog.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                            No consent transitions have been recorded in the audit trail yet.
                          </div>
                        ) : (
                          [...profileData.consentAuditLog]
                            .reverse()
                            .map((entry, idx) => (
                              <div
                                key={`${entry.timestamp || idx}-${idx}`}
                                className="rounded-xl border border-border/70 p-3 text-xs space-y-1.5 bg-card"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 font-semibold">
                                    <Badge variant="outline" className="text-[10px]">
                                      {entry.previousStatus}
                                    </Badge>
                                    <span className="text-muted-foreground">&rarr;</span>
                                    <Badge
                                      variant={
                                        entry.newStatus === "CONSENTED"
                                          ? "success"
                                          : entry.newStatus === "OPTED_OUT"
                                          ? "danger"
                                          : "warning"
                                      }
                                      className="text-[10px]"
                                    >
                                      {entry.newStatus}
                                    </Badge>
                                  </div>
                                  <span className="text-[11px] text-muted-foreground">
                                    {entry.timestamp
                                      ? new Date(entry.timestamp).toLocaleString("en-IN", {
                                          timeZone: "Asia/Kolkata",
                                        })
                                      : "Recorded"}
                                  </span>
                                </div>

                                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                                  <span>
                                    Actor:{" "}
                                    <span className="font-medium text-foreground">
                                      {entry.performedByName || entry.performedBy}
                                    </span>
                                  </span>
                                  <span>
                                    Source:{" "}
                                    <span className="font-medium text-foreground">
                                      {entry.source}
                                    </span>
                                  </span>
                                  {entry.evidenceType && (
                                    <span>
                                      Evidence:{" "}
                                      <span className="font-mono text-foreground">
                                        {entry.evidenceType}
                                        {entry.referenceId ? ` (${entry.referenceId})` : ""}
                                      </span>
                                    </span>
                                  )}
                                </div>

                                {entry.verifiedVerbalDetails && (
                                  <p className="text-[11px] text-muted-foreground">
                                    Verbal verified by{" "}
                                    <span className="font-medium text-foreground">
                                      {entry.verifiedVerbalDetails.verifiedBy}
                                    </span>
                                    : {entry.verifiedVerbalDetails.context}
                                  </p>
                                )}

                                {entry.notes && (
                                  <p className="text-[11px] text-muted-foreground">
                                    Note: {entry.notes}
                                  </p>
                                )}
                              </div>
                            ))
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="pt-4 border-t border-border/80 flex items-center justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSelectedCustomerId(null)}
              >
                Close Drawer
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add Customer */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-border/80 px-5 sm:px-6 py-4 bg-card shrink-0">
              <div className="flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-bold">Add New Customer</h3>
              </div>
              <button
                type="button"
                aria-label="Close add customer dialog"
                onClick={() => setShowAddModal(false)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomer} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
                {formError && (
                  <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}
              <Input
                label="Full Name"
                required
                placeholder="e.g. Simran Kaur"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
              />

              <Input
                label="10-Digit Mobile Phone (Indian)"
                required
                type="tel"
                placeholder="9816012345"
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                helperText="Duplicate mobile numbers are automatically prevented."
              />

              <Input
                label="Email (Optional)"
                type="email"
                placeholder="simran@example.com"
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor={addGenderSelectId} className="block text-sm font-medium mb-1.5">
                    Gender
                  </label>
                  <select
                    id={addGenderSelectId}
                    value={formGender}
                    onChange={(e) => setFormGender(e.target.value)}
                    className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
                    <option value="FEMALE">Female</option>
                    <option value="MALE">Male</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>

                <div>
                  <label htmlFor={addStatusSelectId} className="block text-sm font-medium mb-1.5">
                    Customer Status
                  </label>
                  <select
                    id={addStatusSelectId}
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as any)}
                    className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="ACTIVE">Active</option>
                    <option value="VIP">VIP</option>
                    <option value="INACTIVE">Inactive</option>
                    <option value="BLOCKED">Blocked</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor={addConsentSelectId} className="block text-sm font-medium mb-1.5">
                  Initial WhatsApp Consent Status
                </label>
                <select
                  id={addConsentSelectId}
                  value={formWhatsappConsent === "OPTED_OUT" ? "OPTED_OUT" : "PENDING"}
                  onChange={(e) => setFormWhatsappConsent(e.target.value as any)}
                  className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="PENDING">Pending (Requires Owner Verification &amp; Evidence)</option>
                  <option value="OPTED_OUT">Opted Out (Client Declined Marketing)</option>
                </select>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  To mark a client as CONSENTED, create the profile and have the Salon Owner record documented evidence on the customer profile.
                </p>
              </div>

              <Input
                label="Address / Area (Optional)"
                placeholder="e.g. Chembur, Mumbai"
                value={formAddress}
                onChange={(e) => setFormAddress(e.target.value)}
              />

              <div>
                <label className="block text-sm font-medium mb-1.5">
                  Initial Notes / Preferences
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Styling preferences, sensitivities..."
                  className="w-full rounded-lg border border-input bg-card p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              </div>

              <div className="flex items-center justify-end gap-3 px-5 sm:px-6 py-4 border-t border-border/80 bg-card shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowAddModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="default" isLoading={isSubmitting}>
                  Save Customer
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Customer */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-border/80 px-5 sm:px-6 py-4 bg-card shrink-0">
              <div className="flex items-center gap-2">
                <Edit2 className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-bold">Edit Customer Details</h3>
              </div>
              <button
                type="button"
                aria-label="Close edit customer dialog"
                onClick={() => setShowEditModal(false)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleUpdateCustomer} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
                {formError && (
                  <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}
              <Input
                label="Full Name"
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
              />

              <Input
                label="10-Digit Mobile Phone"
                required
                type="tel"
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
              />

              <Input
                label="Email"
                type="email"
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor={editGenderSelectId} className="block text-sm font-medium mb-1.5">
                    Gender
                  </label>
                  <select
                    id={editGenderSelectId}
                    value={formGender}
                    onChange={(e) => setFormGender(e.target.value)}
                    className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
                    <option value="FEMALE">Female</option>
                    <option value="MALE">Male</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>

                <div>
                  <label htmlFor={editStatusSelectId} className="block text-sm font-medium mb-1.5">
                    Customer Status
                  </label>
                  <select
                    id={editStatusSelectId}
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as any)}
                    className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="ACTIVE">Active</option>
                    <option value="VIP">VIP</option>
                    <option value="INACTIVE">Inactive</option>
                    <option value="BLOCKED">Blocked</option>
                  </select>
                </div>
              </div>

              <div className="rounded-xl border border-border/80 bg-muted/30 p-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-foreground">
                    WhatsApp Marketing Consent
                  </span>
                  {getWhatsappConsentBadge(formWhatsappConsent)}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Consent changes require Salon Owner authorization and documented evidence via the Customer Profile Consent Management panel.
                </p>
              </div>

              <Input
                label="Address"
                value={formAddress}
                onChange={(e) => setFormAddress(e.target.value)}
              />

              <div>
                <label className="block text-sm font-medium mb-1.5">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full rounded-lg border border-input bg-card p-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
              </div>

              <div className="flex items-center justify-end gap-3 px-5 sm:px-6 py-4 border-t border-border/80 bg-card shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowEditModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="default" isLoading={isSubmitting}>
                  Save Changes
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Contact Import Modal (Owner Only) */}
      {isOwner && (
        <ContactImportModal
          isOpen={showImportModal}
          onClose={() => setShowImportModal(false)}
          onSuccess={() => {
            fetchCustomers(1);
          }}
        />
      )}

      {/* Saved Audience Segments Modal (Owner Only) */}
      {isOwner && showSegmentsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="w-full max-w-4xl bg-card border border-border rounded-2xl shadow-2xl p-6 max-h-[90vh] overflow-y-auto">
            <SegmentsView isModal onClose={() => setShowSegmentsModal(false)} />
          </div>
        </div>
      )}

      {/* OWNER-Only WhatsApp Consent Management Modal */}
      {isOwner && (
        <dialog
          ref={consentDialogRef}
          aria-labelledby={consentDialogTitleId}
          onClose={(e) => {
            (e.currentTarget as HTMLDialogElement).returnValue = "";
            setShowConsentModal(false);
          }}
          className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm max-h-[90dvh] overflow-y-auto text-foreground"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-primary" />
                <h2 id={consentDialogTitleId} className="text-lg font-bold">
                  Manage WhatsApp Consent
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close consent dialog"
                onClick={() => setShowConsentModal(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {profileData && (
              <div className="rounded-xl border border-border/80 bg-muted/30 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-foreground">{profileData.name}</p>
                  <p className="font-mono text-muted-foreground">+91 {profileData.phone}</p>
                </div>
                {getWhatsappConsentBadge(profileData.whatsappConsent)}
              </div>
            )}

            {profileData?.whatsappConsent === "OPTED_OUT" && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600" />
                  <span>OPTED_OUT Protection Active</span>
                </p>
                <p className="leading-relaxed">
                  This client has opted out of WhatsApp marketing. Resetting to PENDING is blocked, and re-subscribing requires fresh, verifiable opt-in evidence with timestamped Owner attribution.
                </p>
              </div>
            )}

            {consentFormError && (
              <div
                role="alert"
                aria-live="assertive"
                className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{consentFormError}</span>
              </div>
            )}

            <form
              onSubmit={handleConsentSubmit}
              aria-labelledby={consentDialogTitleId}
              className="space-y-4"
            >
              <div>
                <label
                  htmlFor={consentStatusFieldId}
                  className="block text-sm font-medium mb-1.5"
                >
                  Target Consent Status <span aria-hidden="true">*</span>
                </label>
                <select
                  id={consentStatusFieldId}
                  name="status"
                  required
                  value={consentTargetStatus}
                  onChange={(e) => {
                    setConsentTargetStatus(e.target.value as any);
                    setConsentFormError(null);
                  }}
                  className="w-full min-h-[48px] rounded-lg border border-input bg-card px-3 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="CONSENTED">CONSENTED — Grant with Documented Evidence</option>
                  <option value="OPTED_OUT">OPTED_OUT — Mark Opted Out</option>
                  <option
                    value="PENDING"
                    disabled={profileData?.whatsappConsent === "OPTED_OUT"}
                  >
                    PENDING — Clear Verification (Blocked if Opted Out)
                  </option>
                </select>
              </div>

              {consentTargetStatus === "CONSENTED" && (
                <fieldset className="space-y-3 rounded-xl border border-border/80 p-3.5 bg-muted/10">
                  <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Mandatory Verification Evidence
                  </legend>

                  <div>
                    <label
                      htmlFor={consentEvidenceTypeId}
                      className="block text-sm font-medium mb-1.5"
                    >
                      Evidence Source / Method <span aria-hidden="true">*</span>
                    </label>
                    <select
                      id={consentEvidenceTypeId}
                      name="evidenceType"
                      required
                      value={consentEvidenceType}
                      onChange={(e) => setConsentEvidenceType(e.target.value as any)}
                      className="w-full min-h-[48px] rounded-lg border border-input bg-card px-3 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                    >
                      <option value="WRITTEN_FORM">Written / Signed Consultation Form</option>
                      <option value="DIGITAL_CHECKBOX">Digital Booking Checkbox</option>
                      <option value="INBOUND_KEYWORD">Inbound WhatsApp Opt-In Message</option>
                      <option value="VERIFIED_VERBAL">Verified Verbal Consent</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={consentRefFieldId}
                      className="block text-sm font-medium mb-1.5"
                    >
                      Evidence Reference ID <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id={consentRefFieldId}
                      name="referenceId"
                      type="text"
                      required
                      maxLength={100}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="e.g. FORM-SOL-2026-042 or INBOUND-MSG-109"
                      value={consentReferenceId}
                      onChange={(e) => {
                        setConsentReferenceId(e.target.value);
                        setConsentFormError(null);
                      }}
                      className="w-full min-h-[48px] rounded-lg border border-input bg-card px-3.5 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>

                  {consentEvidenceType === "VERIFIED_VERBAL" && (
                    <div className="space-y-3 pt-1">
                      <div>
                        <label
                          htmlFor={consentVerifiedById}
                          className="block text-sm font-medium mb-1.5"
                        >
                          Verified By (Staff / Owner Name) <span aria-hidden="true">*</span>
                        </label>
                        <input
                          id={consentVerifiedById}
                          name="verifiedBy"
                          type="text"
                          required
                          placeholder="e.g. Ananya (Salon Owner)"
                          value={consentVerifiedBy}
                          onChange={(e) => setConsentVerifiedBy(e.target.value)}
                          className="w-full min-h-[48px] rounded-lg border border-input bg-card px-3.5 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={consentVerbalCtxId}
                          className="block text-sm font-medium mb-1.5"
                        >
                          Operational Context <span aria-hidden="true">*</span>
                        </label>
                        <input
                          id={consentVerbalCtxId}
                          name="verbalContext"
                          type="text"
                          required
                          maxLength={300}
                          placeholder="e.g. Client affirmed WhatsApp offers consent at Chembur billing desk"
                          value={consentVerbalContext}
                          onChange={(e) => setConsentVerbalContext(e.target.value)}
                          className="w-full min-h-[48px] rounded-lg border border-input bg-card px-3.5 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                        />
                      </div>
                    </div>
                  )}

                  {profileData?.whatsappConsent === "OPTED_OUT" && (
                    <div className="flex items-start gap-2.5 pt-1">
                      <input
                        id="confirm-optout-override"
                        type="checkbox"
                        checked={consentConfirmOptOutOverride}
                        onChange={(e) => setConsentConfirmOptOutOverride(e.target.checked)}
                        className="mt-1 h-4 w-4 accent-primary"
                      />
                      <label
                        htmlFor="confirm-optout-override"
                        className="text-xs text-foreground leading-snug"
                      >
                        I confirm this previously opted-out client gave fresh explicit re-opt-in consent backed by the reference ID above.
                      </label>
                    </div>
                  )}
                </fieldset>
              )}

              <div>
                <label
                  htmlFor={consentNotesFieldId}
                  className="block text-sm font-medium mb-1.5"
                >
                  Audit Notes (Optional)
                </label>
                <textarea
                  id={consentNotesFieldId}
                  name="notes"
                  rows={2}
                  maxLength={500}
                  value={consentNotes}
                  onChange={(e) => setConsentNotes(e.target.value)}
                  placeholder="Optional operational details for audit history..."
                  className="w-full rounded-lg border border-input bg-card p-3 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <p className="text-[11px] text-muted-foreground">
                Server timestamp and your authenticated Owner account ID will be permanently recorded in the audit trail.
              </p>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-border/80">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowConsentModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="default" isLoading={isUpdatingConsent}>
                  Save Consent Change
                </Button>
              </div>
            </form>
          </div>
        </dialog>
      )}
    </div>
  );
}
