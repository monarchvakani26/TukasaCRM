"use client";

import { useState, useEffect, useCallback, useId } from "react";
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
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";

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
}

interface StaffOption {
  id: string;
  name: string;
}

export function AppointmentsView({ userRole }: { userRole?: string }) {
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

  const fetchOptions = useCallback(async () => {
    try {
      const [srvRes, stfRes] = await Promise.all([
        fetch("/api/crm/services"),
        fetch("/api/crm/staff"),
      ]);
      const srvJson = await srvRes.json();
      const stfJson = await stfRes.json();

      if (srvJson.success && srvJson.data) {
        setServices(srvJson.data.services);
        if (srvJson.data.services.length > 0) {
          setModalServiceId(srvJson.data.services[0].id);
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
    fetchOptions();
  }, [fetchOptions]);

  useEffect(() => {
    fetchAppointments();
  }, [fetchAppointments]);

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
    if (!modalCustomerName.trim() || !modalCustomerPhone.trim()) {
      setFormError("Customer name and mobile phone are required.");
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await fetch("/api/crm/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceId: modalServiceId,
          date: modalDate,
          startTime: modalTime,
          customerName: modalCustomerName.trim(),
          customerPhone: modalCustomerPhone.trim(),
          staffId: modalStaffId || undefined,
          source: modalSource,
          notes: modalNotes.trim() || undefined,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setFormError(json?.error?.message || "Failed to create appointment");
        setIsSubmitting(false);
        return;
      }

      setModalCustomerName("");
      setModalCustomerPhone("");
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

          <Button
            size="touch"
            variant="default"
            onClick={() => {
              setFormError(null);
              setModalDate(filterDate);
              setShowAddModal(true);
            }}
            className="gap-2 shadow-sm"
          >
            <Plus className="h-5 w-5" />
            <span>New Walk-In / Booking</span>
          </Button>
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
                No bookings scheduled for {filterDate}. Click &quot;New Walk-In / Booking&quot; to schedule a client.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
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
                          {(apt.status === "CONFIRMED" || apt.status === "PENDING") && (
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

                          {apt.status === "COMPLETED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                window.location.assign(`/invoices?appointmentId=${apt.id}`)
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
          )}
        </CardContent>
      </Card>

      {/* Modal: New Walk-In / Phone Booking */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-bold">New Salon Appointment</h3>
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

            <form onSubmit={handleCreateAppointment} className="space-y-4">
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

              <div className="grid grid-cols-2 gap-3">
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

              <div className="pt-2 border-t border-border/80">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                  Customer Details
                </p>
                <div className="space-y-3">
                  <Input
                    label="Customer Full Name"
                    required
                    placeholder="e.g. Pooja Sharma"
                    value={modalCustomerName}
                    onChange={(e) => setModalCustomerName(e.target.value)}
                  />

                  <Input
                    label="10-Digit Mobile Phone"
                    type="tel"
                    required
                    placeholder="9816012345"
                    value={modalCustomerPhone}
                    onChange={(e) => setModalCustomerPhone(e.target.value)}
                  />
                </div>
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

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-border/80">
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

