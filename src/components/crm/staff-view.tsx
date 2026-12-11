"use client";

import { useState, useEffect, useCallback } from "react";
import { AccessDeniedView } from "@/components/crm/access-denied";
import {
  UserCheck,
  UserPlus,
  RefreshCw,
  Phone,
  Mail,
  Clock,
  Power,
  ShieldAlert,
  AlertCircle,
  X,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface WorkingHour {
  day: number;
  isAvailable: boolean;
  startTime: string;
  endTime: string;
}

interface StaffItem {
  id: string;
  name: string;
  phone: string;
  email: string;
  role: string;
  colorCode: string;
  workingHours: WorkingHour[];
  isActive: boolean;
}

const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function StaffView({ userRole }: { userRole?: string }) {
  const [staffList, setStaffList] = useState<StaffItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);

  // Form state
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("Senior Stylist");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isOwner = userRole === "OWNER";

  const fetchStaff = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/crm/staff");
      const json = await res.json();
      if (json.success && json.data) {
        setStaffList(json.data.staff);
      }
    } catch (err) {
      console.error("Failed to fetch staff:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOwner) {
      fetchStaff();
    }
  }, [isOwner, fetchStaff]);

  if (!isOwner) {
    return (
      <AccessDeniedView
        resourceName="Staff Administration"
        requiredRoles={["OWNER"]}
        currentRole={userRole}
      />
    );
  }

  const handleToggleActive = async (id: string, currentStatus: boolean) => {
    if (!isOwner) return;
    try {
      await fetch(`/api/crm/staff/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !currentStatus }),
      });
      fetchStaff();
    } catch (err) {
      console.error("Failed to toggle staff active status:", err);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!name.trim() || !phone.trim()) {
      setFormError("Staff name and mobile number are required.");
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await fetch("/api/crm/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          role: role.trim(),
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setFormError(json?.error?.message || "Failed to create staff member");
        setIsSubmitting(false);
        return;
      }

      setName("");
      setPhone("");
      setEmail("");
      setShowAddModal(false);
      fetchStaff();
    } catch (err: any) {
      setFormError(err.message || "Failed to create staff member");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Staff Members & Stylists
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Manage stylist profiles, weekly shifts, and working schedules for Tukasa Salon Chembur.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchStaff}
            isLoading={isLoading}
            className="gap-1.5"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Sync</span>
          </Button>

          {isOwner && (
            <Button
              size="touch"
              variant="default"
              onClick={() => {
                setFormError(null);
                setShowAddModal(true);
              }}
              className="gap-2 shadow-sm"
            >
              <UserPlus className="h-4 w-4" />
              <span>Add Staff</span>
            </Button>
          )}
        </div>
      </div>

      {!isOwner && (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Read-only access: Stylist creation and shift schedule modifications are restricted to Salon Owners.
          </span>
        </div>
      )}

      {/* Staff Grid Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-5">
        {staffList.map((staff) => (
          <Card
            key={staff.id}
            className={`border transition-all ${
              staff.isActive
                ? "border-border/80 hover:border-primary/40 bg-card"
                : "border-border/50 bg-muted/20 opacity-70"
            }`}
          >
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="h-10 w-10 shrink-0 rounded-full flex items-center justify-center font-bold text-white text-sm"
                    style={{ backgroundColor: staff.colorCode || "#846356" }}
                  >
                    {staff.name.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <CardTitle className="text-base font-bold truncate">
                      {staff.name}
                    </CardTitle>
                    <p className="text-xs text-muted-foreground font-medium truncate">
                      {staff.role}
                    </p>
                  </div>
                </div>

                {isOwner && (
                  <button
                    type="button"
                    onClick={() => handleToggleActive(staff.id, staff.isActive)}
                    className={`h-9 w-9 shrink-0 flex items-center justify-center rounded-lg border transition-colors ${
                      staff.isActive
                        ? "border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                        : "border-border text-muted-foreground hover:bg-muted"
                    }`}
                    title={staff.isActive ? "Deactivate Staff" : "Activate Staff"}
                    aria-label={staff.isActive ? `Deactivate ${staff.name}` : `Activate ${staff.name}`}
                  >
                    <Power className="h-4 w-4" />
                  </button>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-3.5">
              <div className="space-y-1.5 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <Phone className="h-3.5 w-3.5" />
                  <span className="font-mono text-foreground">
                    +91 {staff.phone}
                  </span>
                </div>
                {staff.email && (
                  <div className="flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5" />
                    <span>{staff.email}</span>
                  </div>
                )}
              </div>

              {/* Weekly Working Shifts Preview */}
              <div className="pt-2 border-t border-border/60">
                <p className="text-[11px] font-semibold uppercase text-muted-foreground mb-1.5 flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  <span>Working Shifts</span>
                </p>
                <div className="flex flex-wrap gap-1">
                  {staff.workingHours?.map((wh) => (
                    <span
                      key={wh.day}
                      className={`text-[10px] px-2 py-0.5 rounded font-medium ${
                        wh.isAvailable
                          ? "bg-secondary text-secondary-foreground"
                          : "bg-muted text-muted-foreground/60 line-through"
                      }`}
                      title={`${dayNames[wh.day]}: ${
                        wh.isAvailable
                          ? `${wh.startTime} - ${wh.endTime}`
                          : "Day Off"
                      }`}
                    >
                      {dayNames[wh.day]}
                    </span>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Modal: Add Staff Member */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-border/80 px-5 sm:px-6 py-4 bg-card shrink-0">
              <div className="flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-bold">Add Staff Member</h3>
              </div>
              <button
                type="button"
                aria-label="Close add staff dialog"
                onClick={() => setShowAddModal(false)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateStaff} className="flex flex-col flex-1 min-h-0">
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
                  placeholder="e.g. Priya Verma"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />

                <Input
                  label="Mobile Phone (10 digits)"
                  required
                  type="tel"
                  placeholder="9816011223"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />

                <Input
                  label="Email (Optional)"
                  type="email"
                  placeholder="priya@tukasa.salon"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />

                <Input
                  label="Salon Role / Title"
                  placeholder="Senior Hair & Bridal Specialist"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                />

                <p className="text-xs text-muted-foreground">
                  Staff member will automatically be assigned standard salon shifts (Mon-Sat 10:00 AM - 07:00 PM) with Sunday off.
                </p>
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
                  Save Staff Member
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

