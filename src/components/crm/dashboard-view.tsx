"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Calendar,
  IndianRupee,
  Users,
  UserCheck,
  Clock,
  RefreshCw,
  PlusCircle,
  Receipt,
  CheckCircle2,
  Play,
  XCircle,
  Scissors,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";

interface DashboardMetrics {
  totalAppointments: number;
  completedAppointments: number;
  inServiceAppointments: number;
  upcomingAppointments: number;
  estimatedRevenue: number;
  expectedClientsCount: number;
  activeStaffCount: number;
  collections?: {
    billed: number;
    collected: number;
    pending: number;
    byMethod: {
      cash: number;
      upi: number;
      card: number;
    };
    invoicesCount: number;
  };
}

interface AppointmentRow {
  id: string;
  reference: string;
  customerName: string;
  customerPhone: string;
  serviceName: string;
  durationMinutes: number;
  staffName: string;
  time: string;
  endTime: string;
  price: number;
  status: string;
  source: string;
}

interface DashboardViewProps {
  userRole?: string;
  userName?: string;
}

export function DashboardView({ userRole, userName }: DashboardViewProps) {
  const router = useRouter();
  const canManageFrontDesk = userRole === "OWNER" || userRole === "RECEPTIONIST";
  const [metrics, setMetrics] = useState<DashboardMetrics>({
    totalAppointments: 0,
    completedAppointments: 0,
    inServiceAppointments: 0,
    upcomingAppointments: 0,
    estimatedRevenue: 0,
    expectedClientsCount: 0,
    activeStaffCount: 0,
  });
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState(() => {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  });

  const fetchDashboardData = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch(`/api/crm/dashboard?date=${selectedDate}`, {
        cache: "no-store",
      });
      const json = await res.json();

      if (json.success && json.data) {
        setMetrics(json.data.metrics);
        setAppointments(json.data.appointments);
      }
    } catch (err) {
      console.error("Failed to load dashboard data:", err);
    } finally {
      setIsLoading(false);
    }
  }, [selectedDate]);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  const handleUpdateStatus = async (appointmentId: string, newStatus: string) => {
    try {
      setUpdatingId(appointmentId);
      const res = await fetch(`/api/crm/appointments/${appointmentId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });

      if (res.ok) {
        // Refresh live data
        fetchDashboardData();
      }
    } catch (err) {
      console.error("Failed to update appointment status:", err);
    } finally {
      setUpdatingId(null);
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

  return (
    <div className="space-y-6">
      {/* Live Operational Status Banner */}
      <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-4 text-emerald-950 shadow-sm dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-3 w-3 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
            </span>
            <p className="text-sm font-semibold">
              Live Salon Operations Console • Chembur, Mumbai
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="date"
              aria-label="Select Date for Appointments"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="h-9 px-3 rounded-lg border border-emerald-300 bg-card text-foreground text-xs font-medium shadow-sm"
            />
            <Button
              variant="outline"
              size="sm"
              onClick={fetchDashboardData}
              isLoading={isLoading}
              className="h-9 px-3 text-xs gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Sync</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Greeting and Header Bar */}
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h2 className="font-serif text-2xl xl:text-3xl font-bold tracking-tight text-foreground">
            Welcome, {userName || "Salon Team"}
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Access Role: <span className="font-medium text-foreground">{userRole}</span> •
            Operations overview for {selectedDate}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {canManageFrontDesk ? (
            <>
              <Button
                size="touch"
                variant="default"
                className="gap-2 shadow-sm"
                onClick={() => router.push("/appointments")}
              >
                <PlusCircle className="h-5 w-5" />
                <span>New Appointment</span>
              </Button>
              <Button
                size="touch"
                variant="outline"
                className="gap-2"
                onClick={() => router.push("/invoices")}
              >
                <Receipt className="h-5 w-5" />
                <span>Billing</span>
              </Button>
            </>
          ) : (
            <Button
              size="touch"
              variant="default"
              className="gap-2 shadow-sm"
              onClick={() => router.push("/appointments")}
            >
              <Calendar className="h-5 w-5" />
              <span>View Schedule</span>
            </Button>
          )}
        </div>
      </div>

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 md:gap-5">
        <Card className="border-border/70 hover:border-primary/40 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground min-w-0">
              Total Appointments
            </CardTitle>
            <div className="h-9 w-9 shrink-0 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
              <Calendar className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl md:text-3xl font-bold text-foreground">
              {metrics.totalAppointments}
            </div>
            <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
              <span className="text-emerald-600 font-semibold flex items-center gap-0.5">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {metrics.completedAppointments} Done
              </span>
              <span>•</span>
              <span className="text-sky-600 font-medium">
                {metrics.inServiceAppointments} In Chair
              </span>
            </div>
          </CardContent>
        </Card>

        {canManageFrontDesk ? (
          <Card className="border-border/70 hover:border-primary/40 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground min-w-0">
                Projected Day Revenue
              </CardTitle>
              <div className="h-9 w-9 shrink-0 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-600">
                <IndianRupee className="h-5 w-5" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl md:text-3xl font-bold text-foreground">
                {formatCurrency(metrics.estimatedRevenue)}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Completed and scheduled services
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-border/70 hover:border-primary/40 transition-colors">
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground min-w-0">
                Upcoming &amp; Pending
              </CardTitle>
              <div className="h-9 w-9 shrink-0 rounded-lg bg-sky-500/10 flex items-center justify-center text-sky-600">
                <Clock className="h-5 w-5" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl md:text-3xl font-bold text-foreground">
                {metrics.upcomingAppointments} Scheduled
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Appointments remaining today
              </p>
            </CardContent>
          </Card>
        )}

        <Card className="border-border/70 hover:border-primary/40 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground min-w-0">
              Expected Clients
            </CardTitle>
            <div className="h-9 w-9 shrink-0 rounded-lg bg-salon-gold/15 flex items-center justify-center text-salon-800">
              <Users className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl md:text-3xl font-bold text-foreground">
              {metrics.expectedClientsCount} Guests
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Total visiting salon on this date
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70 hover:border-primary/40 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground min-w-0">
              Stylists on Duty
            </CardTitle>
            <div className="h-9 w-9 shrink-0 rounded-lg bg-salon-200 flex items-center justify-center text-salon-900">
              <UserCheck className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl md:text-3xl font-bold text-foreground">
              {metrics.activeStaffCount} Stylists
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Available based on working shifts
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Daily Collection Summaries Card (Requirement 14 - OWNER & RECEPTIONIST only) */}
      {canManageFrontDesk && metrics.collections && (
        <Card className="border-border/80 bg-card shadow-sm">
          <CardHeader className="pb-3 border-b border-border/70 flex flex-row flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Receipt className="h-5 w-5 text-primary shrink-0" />
              <CardTitle className="text-base font-bold">
                Daily Financial Collection Summary ({selectedDate})
              </CardTitle>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => router.push("/invoices")}
              className="text-xs h-9 shrink-0"
            >
              Open Invoices
            </Button>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 text-xs">
              <div className="rounded-xl border border-border p-3 bg-muted/20">
                <span className="text-muted-foreground font-semibold uppercase text-[10px]">
                  Total Billed
                </span>
                <p className="text-lg font-bold text-foreground mt-1 font-mono">
                  {formatCurrency(metrics.collections.billed)}
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  {metrics.collections.invoicesCount} tax invoice{metrics.collections.invoicesCount !== 1 ? "s" : ""}
                </p>
              </div>

              <div className="rounded-xl border border-emerald-200 p-3 bg-emerald-50/50 dark:bg-emerald-950/20">
                <span className="text-emerald-700 font-semibold uppercase text-[10px]">
                  Realized Collections
                </span>
                <p className="text-lg font-bold text-emerald-600 mt-1 font-mono">
                  {formatCurrency(metrics.collections.collected)}
                </p>
                <p className="text-[11px] text-emerald-700 mt-0.5">
                  Direct cash & UPI deposits
                </p>
              </div>

              <div className="rounded-xl border border-rose-200 p-3 bg-rose-50/50 dark:bg-rose-950/20">
                <span className="text-rose-700 font-semibold uppercase text-[10px]">
                  Outstanding Due
                </span>
                <p className="text-lg font-bold text-rose-600 mt-1 font-mono">
                  {formatCurrency(metrics.collections.pending)}
                </p>
                <p className="text-[11px] text-rose-700 mt-0.5">
                  Pending client balances
                </p>
              </div>

              <div className="rounded-xl border border-border p-3 bg-muted/20">
                <span className="text-muted-foreground font-semibold uppercase text-[10px]">
                  By Payment Method
                </span>
                <div className="mt-1 space-y-0.5 font-mono text-[11px]">
                  <p className="text-foreground">
                    UPI / QR: {formatCurrency(metrics.collections.byMethod.upi)}
                  </p>
                  <p className="text-foreground">
                    Cash: {formatCurrency(metrics.collections.byMethod.cash)}
                  </p>
                  <p className="text-foreground">
                    Card: {formatCurrency(metrics.collections.byMethod.card)}
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Today's Appointments Table Card */}
      <Card className="border-border/80 shadow-sm">
        <CardHeader className="border-b border-border/70 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-lg md:text-xl font-bold">
              Appointments Queue ({selectedDate})
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-1">
              Live schedule queue. Optimized for single-touch status updates on iPad.
            </p>
          </div>
          <Badge variant="secondary" className="self-start md:self-auto font-normal">
            {appointments.length} Total Bookings
          </Badge>
        </CardHeader>

        <CardContent className="p-0">
          {appointments.length === 0 ? (
            <div className="text-center py-12 px-4">
              <div className="mx-auto h-12 w-12 rounded-xl bg-muted/60 flex items-center justify-center text-muted-foreground mb-3">
                <Scissors className="h-6 w-6" />
              </div>
              <h4 className="font-semibold text-base text-foreground">
                No appointments for this date
              </h4>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                No bookings scheduled for {selectedDate}. Walk-in appointments or bookings made on the public website will show here automatically.
              </p>
              {canManageFrontDesk && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => router.push("/appointments")}
                  className="mt-4 gap-1.5"
                >
                  <PlusCircle className="h-4 w-4" />
                  <span>Book Walk-In</span>
                </Button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-border/60">
                {appointments.map((item) => (
                  <div key={`mob-${item.id}`} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 font-medium text-sm text-foreground">
                          <Clock className="h-4 w-4 text-muted-foreground" />
                          <span>{item.time}</span>
                          <span className="text-xs text-muted-foreground">- {item.endTime}</span>
                        </div>
                        <p className="text-[11px] font-mono text-muted-foreground">{item.reference}</p>
                      </div>
                      {getStatusBadge(item.status)}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-foreground">{item.customerName}</p>
                        <p className="text-muted-foreground">{item.customerPhone}</p>
                      </div>
                      <p className="font-bold text-sm text-foreground shrink-0">
                        {formatCurrency(item.price)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">
                        {item.serviceName} ({item.durationMinutes}m)
                      </span>
                      <span className="inline-flex items-center rounded-md bg-secondary px-2 py-0.5 text-[11px] font-medium text-secondary-foreground">
                        {item.staffName}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {item.status === "CONFIRMED" && (
                        <Button
                          size="sm"
                          variant="outline"
                          isLoading={updatingId === item.id}
                          onClick={() => handleUpdateStatus(item.id, "IN_SERVICE")}
                          className="h-9 px-3 text-xs text-sky-700 hover:bg-sky-50 flex-1"
                        >
                          <Play className="h-3.5 w-3.5 mr-1" />
                          <span>Start</span>
                        </Button>
                      )}
                      {item.status === "IN_SERVICE" && (
                        <Button
                          size="sm"
                          variant="default"
                          isLoading={updatingId === item.id}
                          onClick={() => handleUpdateStatus(item.id, "COMPLETED")}
                          className="h-9 px-3 text-xs bg-emerald-600 hover:bg-emerald-700 text-white flex-1"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                          <span>Complete</span>
                        </Button>
                      )}
                      {canManageFrontDesk && item.status === "COMPLETED" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => router.push("/invoices")}
                          className="h-9 px-3 text-xs text-primary hover:bg-primary/10 flex-1"
                        >
                          <span>Bill / Receipt</span>
                        </Button>
                      )}
                      {item.status !== "COMPLETED" && item.status !== "CANCELLED" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          isLoading={updatingId === item.id}
                          onClick={() => handleUpdateStatus(item.id, "CANCELLED")}
                          className="h-9 px-3 text-xs text-muted-foreground hover:text-destructive"
                          title="Cancel Booking"
                        >
                          <XCircle className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop / Tablet Table */}
              <div
                tabIndex={0}
                role="region"
                aria-label="Today's appointments queue table"
                className="hidden md:block overflow-x-auto"
              >
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border/80 bg-muted/30 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    <th className="py-3.5 px-4 md:px-6">Time & Ref</th>
                    <th className="py-3.5 px-4 md:px-6">Customer</th>
                    <th className="py-3.5 px-4 md:px-6">Service</th>
                    <th className="py-3.5 px-4 md:px-6">Stylist</th>
                    <th className="py-3.5 px-4 md:px-6">Price</th>
                    <th className="py-3.5 px-4 md:px-6">Status</th>
                    <th className="py-3.5 px-4 md:px-6 text-right">
                      Quick Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 text-sm">
                  {appointments.map((item) => (
                    <tr
                      key={item.id}
                      className="hover:bg-muted/30 transition-colors"
                    >
                      <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          <Clock className="h-4 w-4 text-muted-foreground" />
                          <span>{item.time}</span>
                          <span className="text-xs text-muted-foreground">
                            - {item.endTime}
                          </span>
                        </div>
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {item.reference}
                        </span>
                      </td>

                      <td className="py-4 px-4 md:px-6">
                        <p className="font-semibold text-foreground">
                          {item.customerName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {item.customerPhone}
                        </p>
                      </td>

                      <td className="py-4 px-4 md:px-6">
                        <p className="font-medium text-foreground">
                          {item.serviceName}
                        </p>
                        <span className="text-xs text-muted-foreground">
                          {item.durationMinutes} mins
                        </span>
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-md bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground">
                          {item.staffName}
                        </span>
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap font-semibold text-foreground">
                        {formatCurrency(item.price)}
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                        {getStatusBadge(item.status)}
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {item.status === "CONFIRMED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              isLoading={updatingId === item.id}
                              onClick={() =>
                                handleUpdateStatus(item.id, "IN_SERVICE")
                              }
                              className="h-8 px-2.5 text-xs text-sky-700 hover:bg-sky-50"
                              title="Start Treatment"
                            >
                              <Play className="h-3.5 w-3.5 mr-1" />
                              <span>Start</span>
                            </Button>
                          )}

                          {item.status === "IN_SERVICE" && (
                            <Button
                              size="sm"
                              variant="default"
                              isLoading={updatingId === item.id}
                              onClick={() =>
                                handleUpdateStatus(item.id, "COMPLETED")
                              }
                              className="h-8 px-2.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                              title="Mark Finished"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                              <span>Complete</span>
                            </Button>
                          )}

                          {canManageFrontDesk && item.status === "COMPLETED" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => router.push("/invoices")}
                              className="h-8 px-2.5 text-xs text-primary hover:bg-primary/10 gap-1"
                              title="Invoice this appointment"
                            >
                              <span>Bill / Receipt</span>
                            </Button>
                          )}

                          {item.status !== "COMPLETED" &&
                            item.status !== "CANCELLED" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                isLoading={updatingId === item.id}
                                onClick={() =>
                                  handleUpdateStatus(item.id, "CANCELLED")
                                }
                                className="h-8 px-2 text-xs text-muted-foreground hover:text-destructive"
                                title="Cancel Appointment"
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
    </div>
  );
}

