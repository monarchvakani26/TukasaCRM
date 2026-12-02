"use client";

import { useState, useEffect, useCallback, useId } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  Clock,
  Plus,
  RefreshCw,
  Play,
  CheckCircle2,
  XCircle,
  Phone,
  Sparkles,
  AlertCircle,
  X,
  MessageSquare,
  Bell,
  Send,
  Search,
  UserPlus,
  UserCheck,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency, normalizePhone } from "@/lib/utils";

interface AppointmentItem {
  id: string;
  reference: string;
  customerName: string;
  customerPhone: string;
  serviceName: string;
  serviceCategory: string;
  durationMinutes: number;
  staffName: string;
  staffColor: string;
  date: string;
  time: string;
  endTime: string;
  price: number;
  status: string;
  source: string;
  notes: string;
  confirmationSentAt?: string | null;
  reminderSentAt?: string | null;
}

interface ServiceOption {
  id: string;
  name: string;
  price: number;
  durationMinutes: number;
  isActive?: boolean;
}

interface StaffOption {
  id: string;
  name: string;
}

interface CustomerOption {
  id: string;
  name: string;
  phone: string;
  status: string;
  totalVisits: number;
  whatsappConsent: string;
}

export function AppointmentsView({ userRole }: { userRole?: string }) {
  const router = useRouter();
  const canManageBookings = userRole === "OWNER" || userRole === "RECEPTIONIST";
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [staffList, setStaffList] = useState<StaffOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Filters
  const [filterDate, setFilterDate] = useState(() => {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  });
  const [filterStatus, setFilterStatus] = useState("ALL");

  // Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [modalServiceId, setModalServiceId] = useState("");
  const [modalDate, setModalDate] = useState(filterDate);
  const [modalTime, setModalTime] = useState("11:00");
  const [modalCustomerName, setModalCustomerName] = useState("");
  const [modalCustomerPhone, setModalCustomerPhone] = useState("");
  const [modalStaffId, setModalStaffId] = useState("");
  const [modalSource, setModalSource] = useState<"WALK_IN" | "PHONE_BOOKING">("WALK_IN");
  const [modalNotes, setModalNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Customer Autocomplete State
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerOption | null>(null);
  const [customerSearchQuery, setCustomerSearchQuery] = useState("");
  const [customerResults, setCustomerResults] = useState<CustomerOption[]>([]);
  const [isSearchingCustomers, setIsSearchingCustomers] = useState(false);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [activeResultIndex, setActiveResultIndex] = useState(-1);
  const [isCreatingNewCustomer, setIsCreatingNewCustomer] = useState(false);
  const [duplicatePhoneMatch, setDuplicatePhoneMatch] = useState<CustomerOption | null>(null);

  const fetchOptions = useCallback(async () => {
    try {
      const [srvRes, stfRes] = await Promise.all([
        fetch("/api/crm/services"),
        fetch("/api/crm/staff"),
      ]);
      const srvJson = await srvRes.json();
      const stfJson = await stfRes.json();

      if (srvJson.success && srvJson.data) {
        const activeServices = (srvJson.data.services as ServiceOption[]).filter(
          (s) => s.isActive !== false
        );
        setServices(activeServices);
        if (activeServices.length > 0) {
          setModalServiceId((prev) =>
            activeServices.some((s) => s.id === prev) ? prev : activeServices[0].id
          );
        }
      }
      if (stfJson.success && stfJson.data) {
        setStaffList(stfJson.data.staff);
      }
    } catch (err) {
      console.error("Failed to load options:", err);
    }
  }, []);

  const fetchAppointments = useCallback(async () => {
    try {
      setIsLoading(true);
      const params = new URLSearchParams({
        date: filterDate,
        status: filterStatus,
      });

      const res = await fetch(`/api/crm/appointments?${params.toString()}`);
      const json = await res.json();
      if (json.success && json.data) {
        setAppointments(json.data.appointments);
      }
    } catch (err) {
      console.error("Failed to fetch appointments:", err);
    } finally {
      setIsLoading(false);
    }
  }, [filterDate, filterStatus]);

  useEffect(() => {
    if (canManageBookings) {
      fetchOptions();
    }
  }, [canManageBookings, fetchOptions]);

  useEffect(() => {
    fetchAppointments();
  }, [fetchAppointments]);

  // Debounced Customer Autocomplete lookup by name or phone
  useEffect(() => {
    if (!showAddModal || selectedCustomer || isCreatingNewCustomer) return;

    const query = customerSearchQuery.trim();
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        setIsSearchingCustomers(true);
        const params = new URLSearchParams({
          page: "1",
          limit: "8",
          search: query,
        });
        const res = await fetch(`/api/crm/customers?${params.toString()}`, {
          signal: controller.signal,
        });
        const json = await res.json();
        if (json.success && json.data?.customers) {
          setCustomerResults(json.data.customers);
          setActiveResultIndex(-1);
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          console.error("Customer search failed:", err);
        }
      } finally {
        setIsSearchingCustomers(false);
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [showAddModal, selectedCustomer, isCreatingNewCustomer, customerSearchQuery]);

  // Duplicate phone detection when registering a new walk-in client
  useEffect(() => {
    if (!showAddModal || !isCreatingNewCustomer) {
      setDuplicatePhoneMatch(null);
      return;
    }

    const digits = normalizePhone(modalCustomerPhone);
    if (digits.length !== 10) {
      setDuplicatePhoneMatch(null);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/crm/customers?page=1&limit=5&search=${encodeURIComponent(digits)}`,
          { signal: controller.signal }
        );
        const json = await res.json();
        if (json.success && Array.isArray(json.data?.customers)) {
          const exact = json.data.customers.find((c: CustomerOption) => c.phone === digits);
          setDuplicatePhoneMatch(exact || null);
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          console.error("Duplicate phone check failed:", err);
        }
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [showAddModal, isCreatingNewCustomer, modalCustomerPhone]);

  const resetCustomerSelection = () => {
    setSelectedCustomer(null);
    setCustomerSearchQuery("");
    setIsCreatingNewCustomer(false);
    setModalCustomerName("");
    setModalCustomerPhone("");
    setDuplicatePhoneMatch(null);
    setShowCustomerDropdown(false);
    setActiveResultIndex(-1);
  };

  const handleSelectCustomerOption = (customer: CustomerOption) => {
    setSelectedCustomer(customer);
    setIsCreatingNewCustomer(false);
    setDuplicatePhoneMatch(null);
    setShowCustomerDropdown(false);
    setCustomerSearchQuery("");
    setFormError(null);
  };

  const handleUpdateStatus = async (id: string, status: string) => {
    try {
      setUpdatingId(id);
      const res = await fetch(`/api/crm/appointments/${id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        fetchAppointments();
      }
    } catch (err) {
      console.error("Failed to update status:", err);
    } finally {
      setUpdatingId(null);
    }
  };

  const [sendingWhatsAppId, setSendingWhatsAppId] = useState<string | null>(null);

  const handleSendWhatsApp = async (
    appointmentId: string,
    action: "CONFIRMATION" | "REMINDER"
  ) => {
    try {
      setSendingWhatsAppId(`${appointmentId}_${action}`);
      const res = await fetch(`/api/crm/appointments/${appointmentId}/whatsapp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Failed to send WhatsApp message");
        return;
      }
      alert(data.message || "Message delivered successfully!");
      fetchAppointments();
    } catch (e: any) {
      alert("Network error sending WhatsApp message");
    } finally {
      setSendingWhatsAppId(null);
    }
  };

  const handleCreateAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!modalServiceId) {
      setFormError("Please select a salon service.");
      return;
    }

    if (!selectedCustomer && !isCreatingNewCustomer) {
      setFormError(
        "Please search and select an existing customer, or choose 'Register New Client'."
      );
      return;
    }

    if (isCreatingNewCustomer) {
      if (!modalCustomerName.trim() || modalCustomerName.trim().length < 2) {
        setFormError("New client full name (at least 2 characters) is required.");
        return;
      }
      const digits = normalizePhone(modalCustomerPhone);
      if (digits.length !== 10) {
        setFormError("Please enter a valid 10-digit Indian mobile number.");
        return;
      }
      if (duplicatePhoneMatch) {
        setFormError(
          `Mobile +91 ${digits} already belongs to "${duplicatePhoneMatch.name}". Click "Use Existing Client" above to avoid creating a duplicate.`
        );
        return;
      }
    }

    try {
      setIsSubmitting(true);
      const payload: Record<string, any> = {
        serviceId: modalServiceId,
        date: modalDate,
        startTime: modalTime,
        staffId: modalStaffId || undefined,
        source: modalSource,
        notes: modalNotes.trim() || undefined,
      };

      if (selectedCustomer) {
        payload.customerId = selectedCustomer.id;
      } else {
        payload.customerName = modalCustomerName.trim();
        payload.customerPhone = normalizePhone(modalCustomerPhone);
      }

      const res = await fetch("/api/crm/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok) {
        setFormError(json?.error?.message || "Failed to create appointment");
        setIsSubmitting(false);
        return;
      }

      resetCustomerSelection();
      setModalNotes("");
      setShowAddModal(false);
      fetchAppointments();
    } catch (err: any) {
      setFormError(err.message || "Failed to schedule appointment");
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "COMPLETED":
        return <Badge variant="success">Completed</Badge>;
      case "IN_SERVICE":
        return <Badge variant="info">In Service</Badge>;
      case "CONFIRMED":
        return <Badge variant="default">Confirmed</Badge>;
      case "PENDING":
        return <Badge variant="warning">Pending</Badge>;
      case "CANCELLED":
        return <Badge variant="danger">Cancelled</Badge>;
      case "NO_SHOW":
        return <Badge variant="secondary">No Show</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const serviceSelectId = useId();
  const stylistSelectId = useId();
  const bookingTypeSelectId = useId();
  const customerComboboxId = useId();
  const customerListboxId = useId();

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Appointment Schedule
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Dispatch calendar for online bookings, walk-ins, and phone appointments.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchAppointments}
            isLoading={isLoading}
            className="gap-1.5"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Refresh</span>
          </Button>

          {canManageBookings && (
            <Button
              size="touch"
              variant="default"
              onClick={() => {
                setFormError(null);
                resetCustomerSelection();
                setModalDate(filterDate);
                setShowAddModal(true);
              }}
              className="gap-2 shadow-sm"
            >
              <Plus className="h-5 w-5" />
              <span>New Walk-In / Booking</span>
            </Button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="border-border/80">
        <CardContent className="p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-muted-foreground" />
              <input
                type="date"
                aria-label="Filter by Appointment Date"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
                className="h-10 px-3 rounded-lg border border-input bg-card text-foreground text-sm font-medium shadow-sm"
              />
            </div>

            <select
              aria-label="Filter by Appointment Status"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="h-10 px-3 rounded-lg border border-input bg-card text-foreground text-sm font-medium shadow-sm"
            >
              <option value="ALL">All Statuses</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="IN_SERVICE">In Service</option>
              <option value="COMPLETED">Completed</option>
              <option value="PENDING">Pending</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
          </div>

          <div className="text-xs text-muted-foreground font-medium">
            Showing {appointments.length} appointments for {filterDate}
          </div>
        </CardContent>
      </Card>

      {/* Appointments List / Table */}
      <Card className="border-border/80 shadow-sm">
        <CardContent className="p-0">
          {appointments.length === 0 ? (
            <div className="text-center py-12 px-4">
              <Calendar className="mx-auto h-12 w-12 text-muted-foreground mb-3 opacity-40" />
              <h4 className="font-semibold text-base text-foreground">
                No appointments found for this filter
              </h4>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                No bookings scheduled for {filterDate}.{" "}
                {canManageBookings
                  ? 'Click "New Walk-In / Booking" to schedule a client.'
                  : "Scheduled appointments for your shift will appear here."}
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-border/60">
                {appointments.map((apt) => (
                  <div key={`mob-${apt.id}`} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 font-medium text-sm text-foreground">
                          <Clock className="h-4 w-4 text-muted-foreground" />
                          <span>{apt.time}</span>
                          <span className="text-xs text-muted-foreground">- {apt.endTime}</span>
                        </div>
                        <p className="text-[11px] font-mono text-muted-foreground">{apt.reference}</p>
                      </div>
                      {getStatusBadge(apt.status)}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-foreground">{apt.customerName}</p>
                        <p className="font-mono text-muted-foreground">+91 {apt.customerPhone}</p>
                      </div>
                      <p className="font-bold text-sm text-foreground shrink-0">
                        {formatCurrency(apt.price)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">
                        {apt.serviceName} ({apt.durationMinutes} mins)
                      </span>
                      <span className="inline-flex items-center rounded-md bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground">
                        {apt.staffName}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {canManageBookings &&
                        (apt.status === "CONFIRMED" || apt.status === "PENDING") && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              isLoading={sendingWhatsAppId === `${apt.id}_CONFIRMATION`}
                              onClick={() => handleSendWhatsApp(apt.id, "CONFIRMATION")}
                              className="h-9 px-2.5 text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                              aria-label={`Send WhatsApp confirmation for ${apt.customerName}`}
                            >
                              <MessageSquare className="h-3.5 w-3.5 mr-1" />
                              <span>WA</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              isLoading={sendingWhatsAppId === `${apt.id}_REMINDER`}
                              onClick={() => handleSendWhatsApp(apt.id, "REMINDER")}
                              className="h-9 px-2.5 text-xs text-sky-700 border-sky-200 hover:bg-sky-50"
                              aria-label={`Send reminder for ${apt.customerName}`}
                            >
                              <Bell className="h-3.5 w-3.5 mr-1" />
                              <span>Remind</span>
                            </Button>
                          </>
                        )}

                      {apt.status === "CONFIRMED" && (
                        <Button
                          size="sm"
                          variant="outline"
                          isLoading={updatingId === apt.id}
                          onClick={() => handleUpdateStatus(apt.id, "IN_SERVICE")}
                          className="h-9 px-3 text-xs text-sky-700 hover:bg-sky-50 flex-1"
                        >
                          <Play className="h-3.5 w-3.5 mr-1" />
                          <span>Start</span>
                        </Button>
                      )}

                      {apt.status === "IN_SERVICE" && (
                        <Button
                          size="sm"
                          variant="default"
                          isLoading={updatingId === apt.id}
                          onClick={() => handleUpdateStatus(apt.id, "COMPLETED")}
                          className="h-9 px-3 text-xs bg-emerald-600 hover:bg-emerald-700 text-white flex-1"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                          <span>Complete</span>
                        </Button>
                      )}

                      {canManageBookings && apt.status === "COMPLETED" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => router.push(`/invoices?appointmentId=${apt.id}`)}
                          className="h-9 px-3 text-xs text-primary hover:bg-primary/10 flex-1"
                        >
                          <span>Bill / Invoice</span>
                        </Button>
                      )}

                      {apt.status !== "COMPLETED" && apt.status !== "CANCELLED" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          isLoading={updatingId === apt.id}
                          onClick={() => handleUpdateStatus(apt.id, "CANCELLED")}
                          className="h-9 px-2.5 text-xs text-muted-foreground hover:text-destructive"
                          aria-label={`Cancel appointment for ${apt.customerName}`}
                        >
                          <XCircle className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-label="Appointments schedule table"
                className="hidden md:block overflow-x-auto"
              >
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border/80 bg-muted/30 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    <th className="py-3.5 px-4 md:px-6">Time & Ref</th>
                    <th className="py-3.5 px-4 md:px-6">Customer</th>
                    <th className="py-3.5 px-4 md:px-6">Service</th>
                    <th className="py-3.5 px-4 md:px-6">Stylist</th>
                    <th className="py-3.5 px-4 md:px-6">Source</th>
                    <th className="py-3.5 px-4 md:px-6">Price</th>
                    <th className="py-3.5 px-4 md:px-6">Status</th>
                    <th className="py-3.5 px-4 md:px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 text-sm">
                  {appointments.map((apt) => (
                    <tr
                      key={apt.id}
                      className="hover:bg-muted/30 transition-colors"
                    >
                      <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          <Clock className="h-4 w-4 text-muted-foreground" />
                          <span>{apt.time}</span>
                          <span className="text-xs text-muted-foreground">
                            - {apt.endTime}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {apt.reference}
                        </span>
                      </td>

                      <td className="py-4 px-4 md:px-6">
                        <p className="font-semibold text-foreground">
                          {apt.customerName}
                        </p>
                        <p className="text-xs text-muted-foreground font-mono">
                          +91 {apt.customerPhone}
                        </p>
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          {apt.confirmationSentAt && (
                            <span
                              className="inline-flex items-center gap-0.5 text-[10px] font-medium text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded"
                              title={`Confirmation sent: ${new Date(apt.confirmationSentAt).toLocaleString()}`}
                            >
                              <MessageSquare className="h-2.5 w-2.5" /> Confirmed
                            </span>
                          )}
                          {apt.reminderSentAt && (
                            <span
                              className="inline-flex items-center gap-0.5 text-[10px] font-medium text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded"
                              title={`Reminder sent: ${new Date(apt.reminderSentAt).toLocaleString()}`}
                            >
                              <Bell className="h-2.5 w-2.5" /> Reminded
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-4 px-4 md:px-6">
                        <p className="font-medium text-foreground">
                          {apt.serviceName}
                        </p>
                        <span className="text-xs text-muted-foreground">
                          {apt.durationMinutes} mins
                        </span>
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-md bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
                          {apt.staffName}
                        </span>
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          {apt.source === "ONLINE_BOOKING"
                            ? "Website"
                            : apt.source === "PHONE_BOOKING"
                              ? "Phone"
                              : "Walk-In"}
                        </span>
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap font-semibold text-foreground">
                        {formatCurrency(apt.price)}
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                        {getStatusBadge(apt.status)}
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {canManageBookings &&
                            (apt.status === "CONFIRMED" || apt.status === "PENDING") && (
                              <>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  isLoading={sendingWhatsAppId === `${apt.id}_CONFIRMATION`}
                                  onClick={() => handleSendWhatsApp(apt.id, "CONFIRMATION")}
                                  className="h-8 px-2 text-xs text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                                  title="Send / Resend WhatsApp Confirmation"
                                >
                                  <MessageSquare className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  isLoading={sendingWhatsAppId === `${apt.id}_REMINDER`}
                                  onClick={() => handleSendWhatsApp(apt.id, "REMINDER")}
                                  className="h-8 px-2 text-xs text-sky-600 hover:text-sky-700 hover:bg-sky-50"
                                  title="Send WhatsApp 24h Reminder"
                                >
                                  <Bell className="h-3.5 w-3.5" />
                                </Button>
                              </>
                            )}

                          {apt.status === "CONFIRMED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              isLoading={updatingId === apt.id}
                              onClick={() =>
                                handleUpdateStatus(apt.id, "IN_SERVICE")
                              }
                              className="h-8 px-2.5 text-xs text-sky-700 hover:bg-sky-50"
                            >
                              <Play className="h-3.5 w-3.5 mr-1" />
                              <span>Start</span>
                            </Button>
                          )}

                          {apt.status === "IN_SERVICE" && (
                            <Button
                              size="sm"
                              variant="default"
                              isLoading={updatingId === apt.id}
                              onClick={() =>
                                handleUpdateStatus(apt.id, "COMPLETED")
                              }
                              className="h-8 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                              <span>Complete</span>
                            </Button>
                          )}

                          {canManageBookings && apt.status === "COMPLETED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                router.push(`/invoices?appointmentId=${apt.id}`)
                              }
                              className="h-8 px-2.5 text-xs text-primary hover:bg-primary/10 gap-1"
                              title="Invoice this appointment"
                            >
                              <span>Bill / Invoice</span>
                            </Button>
                          )}

                          {apt.status !== "COMPLETED" &&
                            apt.status !== "CANCELLED" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                isLoading={updatingId === apt.id}
                                onClick={() =>
                                  handleUpdateStatus(apt.id, "CANCELLED")
                                }
                                className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive"
                                title="Cancel Booking"
                              >
                                <XCircle className="h-3.5 w-3.5" />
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

      {/* Modal: New Walk-In / Phone Booking (OWNER & RECEPTIONIST only) */}
      {canManageBookings && showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-border/80 px-5 sm:px-6 py-4 bg-card shrink-0">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-bold">New Salon Appointment</h3>
              </div>
              <button
                type="button"
                aria-label="Close appointment dialog"
                onClick={() => setShowAddModal(false)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAppointment} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
                {formError && (
                  <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}
              <div>
                <label
                  htmlFor={serviceSelectId}
                  className="block text-sm font-medium mb-1.5"
                >
                  Select Service *
                </label>
                <select
                  id={serviceSelectId}
                  value={modalServiceId}
                  onChange={(e) => setModalServiceId(e.target.value)}
                  className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  {services.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.durationMinutes} mins - {formatCurrency(s.price)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Date"
                  type="date"
                  required
                  value={modalDate}
                  onChange={(e) => setModalDate(e.target.value)}
                />

                <Input
                  label="Start Time (24h)"
                  type="time"
                  required
                  value={modalTime}
                  onChange={(e) => setModalTime(e.target.value)}
                />
              </div>

              <div>
                <label
                  htmlFor={stylistSelectId}
                  className="block text-sm font-medium mb-1.5"
                >
                  Assigned Stylist (Optional)
                </label>
                <select
                  id={stylistSelectId}
                  value={modalStaffId}
                  onChange={(e) => setModalStaffId(e.target.value)}
                  className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="">Any Available Stylist</option>
                  {staffList.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-2 border-t border-border/80 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Customer Selection *
                  </p>
                  {(selectedCustomer || isCreatingNewCustomer) && (
                    <button
                      type="button"
                      onClick={resetCustomerSelection}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Change / Search Again
                    </button>
                  )}
                </div>

                {selectedCustomer ? (
                  <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-9 w-9 rounded-lg bg-emerald-700 text-white flex items-center justify-center font-bold shrink-0">
                        <UserCheck className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-foreground truncate">
                            {selectedCustomer.name}
                          </span>
                          <Badge variant="outline" className="text-[10px]">
                            {selectedCustomer.status}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground font-mono">
                          +91 {selectedCustomer.phone} • {selectedCustomer.totalVisits} visits
                        </p>
                      </div>
                    </div>
                  </div>
                ) : isCreatingNewCustomer ? (
                  <div className="space-y-3 rounded-xl border border-border/80 bg-muted/20 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <UserPlus className="h-3.5 w-3.5 text-primary" />
                        <span>New Walk-In / Client Profile</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCreatingNewCustomer(false);
                          setDuplicatePhoneMatch(null);
                          setShowCustomerDropdown(true);
                        }}
                        className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
                      >
                        Back to Search
                      </button>
                    </div>

                    <Input
                      label="Customer Full Name *"
                      required
                      autoComplete="name"
                      placeholder="e.g. Pooja Sharma"
                      value={modalCustomerName}
                      onChange={(e) => setModalCustomerName(e.target.value)}
                    />

                    <Input
                      label="10-Digit Mobile Phone *"
                      type="tel"
                      inputMode="numeric"
                      required
                      autoComplete="tel-national"
                      placeholder="9816012345"
                      value={modalCustomerPhone}
                      onChange={(e) => setModalCustomerPhone(e.target.value)}
                    />

                    {duplicatePhoneMatch && (
                      <div
                        role="alert"
                        className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2"
                      >
                        <div className="flex items-start gap-2">
                          <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                          <div>
                            <p className="font-semibold">
                              Existing customer found with +91 {duplicatePhoneMatch.phone}
                            </p>
                            <p className="text-[11px] text-amber-900">
                              {duplicatePhoneMatch.name} ({duplicatePhoneMatch.totalVisits} visits)
                            </p>
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="default"
                          onClick={() => handleSelectCustomerOption(duplicatePhoneMatch)}
                          className="h-8 text-xs w-full"
                        >
                          Use Existing Client ({duplicatePhoneMatch.name})
                        </Button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="relative">
                    <label
                      htmlFor={customerComboboxId}
                      className="block text-sm font-medium mb-1.5"
                    >
                      Search Existing Client (Name or 10-Digit Phone) *
                    </label>
                    <div className="relative">
                      <Search className="absolute left-3.5 top-3.5 h-4 w-4 text-muted-foreground pointer-events-none" />
                      <input
                        id={customerComboboxId}
                        type="text"
                        role="combobox"
                        aria-expanded={showCustomerDropdown}
                        aria-controls={customerListboxId}
                        aria-autocomplete="list"
                        aria-activedescendant={
                          activeResultIndex >= 0 && customerResults[activeResultIndex]
                            ? `${customerListboxId}-opt-${customerResults[activeResultIndex].id}`
                            : undefined
                        }
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="Type client name or mobile number..."
                        value={customerSearchQuery}
                        onFocus={() => setShowCustomerDropdown(true)}
                        onChange={(e) => {
                          setCustomerSearchQuery(e.target.value);
                          setShowCustomerDropdown(true);
                        }}
                        onKeyDown={(e) => {
                          if ((e.nativeEvent as KeyboardEvent).isComposing) return;
                          if (e.key === "ArrowDown") {
                            e.preventDefault();
                            setShowCustomerDropdown(true);
                            setActiveResultIndex((prev) =>
                              customerResults.length > 0
                                ? Math.min(prev + 1, customerResults.length - 1)
                                : -1
                            );
                          } else if (e.key === "ArrowUp") {
                            e.preventDefault();
                            setActiveResultIndex((prev) => Math.max(prev - 1, 0));
                          } else if (
                            e.key === "Enter" &&
                            showCustomerDropdown &&
                            activeResultIndex >= 0 &&
                            customerResults[activeResultIndex]
                          ) {
                            e.preventDefault();
                            handleSelectCustomerOption(customerResults[activeResultIndex]);
                          } else if (e.key === "Escape") {
                            setShowCustomerDropdown(false);
                          }
                        }}
                        className="w-full min-h-[44px] rounded-lg border border-input bg-card pl-10 pr-4 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                      />
                    </div>

                    {showCustomerDropdown && (
                      <div className="mt-1.5 w-full rounded-xl border border-border bg-card shadow-lg overflow-hidden z-20">
                        <ul
                          id={customerListboxId}
                          role="listbox"
                          aria-label="Matching salon customers"
                          className="max-h-52 overflow-y-auto divide-y divide-border/60"
                        >
                          {isSearchingCustomers ? (
                            <li className="px-3.5 py-3 text-xs text-muted-foreground">
                              Searching customers...
                            </li>
                          ) : customerResults.length === 0 ? (
                            <li className="px-3.5 py-3 text-xs text-muted-foreground">
                              No existing customers match{" "}
                              {customerSearchQuery.trim()
                                ? `"${customerSearchQuery.trim()}"`
                                : "your search"}
                              .
                            </li>
                          ) : (
                            customerResults.map((cust, idx) => (
                              <li
                                key={cust.id}
                                id={`${customerListboxId}-opt-${cust.id}`}
                                role="option"
                                aria-selected={idx === activeResultIndex}
                                className={`px-3.5 py-2.5 cursor-pointer flex items-center justify-between gap-2 text-xs transition-colors ${idx === activeResultIndex
                                  ? "bg-primary/10 text-foreground"
                                  : "hover:bg-muted/60"
                                  }`}
                                onMouseDown={(ev) => {
                                  ev.preventDefault();
                                  handleSelectCustomerOption(cust);
                                }}
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-foreground truncate">
                                    {cust.name}
                                  </p>
                                  <p className="font-mono text-[11px] text-muted-foreground">
                                    +91 {cust.phone}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-[11px] text-muted-foreground">
                                    {cust.totalVisits} visits
                                  </span>
                                  <Badge variant="outline" className="text-[10px]">
                                    {cust.status}
                                  </Badge>
                                </div>
                              </li>
                            ))
                          )}
                        </ul>

                        <div className="border-t border-border bg-muted/30 p-2">
                          <button
                            type="button"
                            onMouseDown={(ev) => {
                              ev.preventDefault();
                              setShowCustomerDropdown(false);
                              setIsCreatingNewCustomer(true);
                              const trimmed = customerSearchQuery.trim();
                              const digits = normalizePhone(trimmed);
                              if (digits.length >= 6 && /^\d+$/.test(trimmed.replace(/[\s+-]/g, ""))) {
                                setModalCustomerPhone(digits);
                                setModalCustomerName("");
                              } else {
                                setModalCustomerName(trimmed);
                                setModalCustomerPhone("");
                              }
                            }}
                            className="w-full min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/10 flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                            <span>+ Register New Client</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor={bookingTypeSelectId}
                  className="block text-sm font-medium mb-1.5"
                >
                  Booking Source
                </label>
                <select
                  id={bookingTypeSelectId}
                  value={modalSource}
                  onChange={(e) =>
                    setModalSource(e.target.value as "WALK_IN" | "PHONE_BOOKING")
                  }
                  className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="WALK_IN">In-Person Walk-In</option>
                  <option value="PHONE_BOOKING">Phone Reservation</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1.5">
                  Treatment Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={modalNotes}
                  onChange={(e) => setModalNotes(e.target.value)}
                  placeholder="Special requests or instructions..."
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
                  Schedule Appointment
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

