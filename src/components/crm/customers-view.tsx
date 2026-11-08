"use client";

import { useState, useEffect, useCallback, useId } from "react";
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

interface CustomerProfileDetail extends CustomerListItem {
  updatedAt?: string;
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
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [profileTab, setProfileTab] = useState<"APPOINTMENTS" | "INVOICES" | "NOTES">("APPOINTMENTS");

  // Inline notes save
  const [editableNotes, setEditableNotes] = useState("");
  const [isSavingNotes, setIsSavingNotes] = useState(false);
  const [notesSaveMsg, setNotesSaveMsg] = useState<string | null>(null);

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

  // Fetch full customer profile & histories
  const openCustomerProfile = async (id: string) => {
    try {
      setSelectedCustomerId(id);
      setIsProfileLoading(true);
      setProfileTab("APPOINTMENTS");
      setNotesSaveMsg(null);

      const res = await fetch(`/api/crm/customers/${id}`);
      const json = await res.json();

      if (json.success && json.data) {
        setProfileData(json.data.customer);
        setAppointmentHistory(json.data.appointments || []);
        setInvoiceHistory(json.data.invoices || []);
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
          whatsappConsent: formWhatsappConsent,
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
          whatsappConsent: formWhatsappConsent,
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
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Customer Directory
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Browse clients, view visit & billing histories, manage notes, and track WhatsApp consent. Total:{" "}
            <span className="font-semibold text-foreground">{pagination.totalCount}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchCustomers(1)}
            isLoading={isLoading}
            className="gap-1.5"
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
                className="gap-1.5 text-xs h-9"
              >
                <Users className="h-4 w-4 text-primary" />
                <span>Audience Segments</span>
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowImportModal(true)}
                className="gap-1.5 text-xs h-9"
              >
                <UploadCloud className="h-4 w-4 text-emerald-600" />
                <span>Import Contacts</span>
              </Button>
            </>
          )}

          {!isStaffOnly && (
            <Button
              size="touch"
              variant="default"
              onClick={openAddModal}
              className="gap-2 shadow-sm"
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
            <div className="overflow-x-auto">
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
                            className="h-8 px-2.5 text-xs text-primary"
                            onClick={() => openCustomerProfile(c.id)}
                          >
                            <span>Profile</span>
                            <ChevronRight className="h-3.5 w-3.5 ml-1" />
                          </Button>

                          {!isStaffOnly && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                              onClick={() => openEditModal(c)}
                              title="Edit Customer"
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

                  {/* Tabs: Appointments / Invoices / Notes */}
                  <div className="flex items-center gap-1 border-b border-border/80 pb-2">
                    <button
                      type="button"
                      onClick={() => setProfileTab("APPOINTMENTS")}
                      className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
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
                      className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
                        profileTab === "INVOICES"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      Invoices ({invoiceHistory.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setProfileTab("NOTES")}
                      className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
                        profileTab === "NOTES"
                          ? "bg-primary text-primary-foreground"
                          : "text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      Client Notes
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
                              <a
                                href={`/invoices?search=${encodeURIComponent(inv.invoiceNumber)}`}
                                className="text-[10px] text-primary hover:underline font-medium inline-block"
                              >
                                View in Billing &rarr;
                              </a>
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
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <div className="flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-bold">Add New Customer</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleCreateCustomer} className="space-y-4">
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

              <div className="grid grid-cols-2 gap-3">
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
                  WhatsApp Marketing Consent
                </label>
                <select
                  id={addConsentSelectId}
                  value={formWhatsappConsent}
                  onChange={(e) => setFormWhatsappConsent(e.target.value as any)}
                  className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="CONSENTED">Consented (Agreed to WhatsApp Reminders & Offers)</option>
                  <option value="PENDING">Pending (Not yet asked)</option>
                  <option value="OPTED_OUT">Opted Out</option>
                </select>
              </div>

              <Input
                label="Address / Area (Optional)"
                placeholder="e.g. Mall Road, Solan"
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

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-border/80">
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
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <div className="flex items-center gap-2">
                <Edit2 className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-bold">Edit Customer Details</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleUpdateCustomer} className="space-y-4">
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

              <div className="grid grid-cols-2 gap-3">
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

              <div>
                <label htmlFor={editConsentSelectId} className="block text-sm font-medium mb-1.5">
                  WhatsApp Marketing Consent
                </label>
                <select
                  id={editConsentSelectId}
                  value={formWhatsappConsent}
                  onChange={(e) => setFormWhatsappConsent(e.target.value as any)}
                  className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="CONSENTED">Consented</option>
                  <option value="PENDING">Pending</option>
                  <option value="OPTED_OUT">Opted Out</option>
                </select>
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

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-border/80">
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
    </div>
  );
}
