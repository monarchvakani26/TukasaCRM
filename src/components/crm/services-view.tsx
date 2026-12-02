"use client";

import { useState, useEffect, useCallback, useId, useRef } from "react";
import {
  Sparkles,
  Plus,
  RefreshCw,
  Clock,
  IndianRupee,
  CheckCircle2,
  AlertCircle,
  X,
  Power,
  Edit2,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";

interface ServiceItem {
  id: string;
  name: string;
  category: string;
  durationMinutes: number;
  bufferTimeMinutes: number;
  price: number;
  description: string;
  isActive: boolean;
}

export function ServicesView({ userRole }: { userRole?: string }) {
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Add / Edit service form state
  const [name, setName] = useState("");
  const [category, setCategory] = useState("HAIRCUT");
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [bufferTimeMinutes, setBufferTimeMinutes] = useState(10);
  const [price, setPrice] = useState(850);
  const [description, setDescription] = useState("");
  const [isActiveField, setIsActiveField] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isOwner = userRole === "OWNER";
  const newCatId = useId();
  const editCatId = useId();
  const editTitleId = useId();
  const editNameId = useId();
  const editDurationId = useId();
  const editBufferId = useId();
  const editPriceId = useId();
  const editDescId = useId();
  const editActiveId = useId();
  const editDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = editDialogRef.current;
    if (!dialog) return;
    if (editingService) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [editingService]);

  const fetchServices = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch("/api/crm/services");
      const json = await res.json();
      if (json.success && json.data) {
        setServices(json.data.services);
      }
    } catch (err) {
      console.error("Failed to fetch services:", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchServices();
  }, [fetchServices]);

  const handleToggleActive = async (id: string, currentStatus: boolean) => {
    if (!isOwner) return;
    setActionError(null);
    try {
      const res = await fetch(`/api/crm/services/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !currentStatus }),
      });
      const json = await res.json();
      if (!res.ok) {
        setActionError(json?.error?.message || "Failed to update service status.");
        return;
      }
      fetchServices();
    } catch (err) {
      console.error("Failed to toggle service status:", err);
      setActionError("Network error while updating service status.");
    }
  };

  const openAddServiceModal = () => {
    setName("");
    setCategory("HAIRCUT");
    setDurationMinutes(45);
    setBufferTimeMinutes(10);
    setPrice(850);
    setDescription("");
    setIsActiveField(true);
    setFormError(null);
    setShowAddModal(true);
  };

  const openEditServiceModal = (service: ServiceItem) => {
    if (!isOwner) return;
    setEditingService(service);
    setName(service.name);
    setCategory(service.category);
    setDurationMinutes(service.durationMinutes);
    setBufferTimeMinutes(service.bufferTimeMinutes || 0);
    setPrice(service.price);
    setDescription(service.description || "");
    setIsActiveField(service.isActive);
    setFormError(null);
  };

  const handleUpdateService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingService || !isOwner) return;
    setFormError(null);

    if (!name.trim() || name.trim().length < 2) {
      setFormError("Service name must be at least 2 characters.");
      return;
    }
    if (Number(durationMinutes) < 5 || Number(durationMinutes) > 480) {
      setFormError("Duration must be between 5 and 480 minutes.");
      return;
    }
    if (Number(bufferTimeMinutes) < 0 || Number(bufferTimeMinutes) > 60) {
      setFormError("Buffer time must be between 0 and 60 minutes.");
      return;
    }
    if (Number(price) < 0) {
      setFormError("Service price cannot be negative.");
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await fetch(`/api/crm/services/${editingService.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          category,
          durationMinutes: Number(durationMinutes),
          bufferTimeMinutes: Number(bufferTimeMinutes),
          price: Number(price),
          description: description.trim(),
          isActive: isActiveField,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setFormError(json?.error?.message || "Failed to update service");
        return;
      }

      setEditingService(null);
      fetchServices();
    } catch (err: any) {
      setFormError(err.message || "Failed to update service");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!name.trim()) {
      setFormError("Service name is required.");
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await fetch("/api/crm/services", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          category,
          durationMinutes: Number(durationMinutes),
          bufferTimeMinutes: Number(bufferTimeMinutes),
          price: Number(price),
          description: description.trim() || undefined,
          isActive: true,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setFormError(json?.error?.message || "Failed to create service");
        setIsSubmitting(false);
        return;
      }

      setName("");
      setDescription("");
      setShowAddModal(false);
      fetchServices();
    } catch (err: any) {
      setFormError(err.message || "Failed to create service");
    } finally {
      setIsSubmitting(false);
    }
  };

  const categories = [
    { value: "ALL", label: "All Categories" },
    { value: "HAIRCUT", label: "Haircuts & Styling" },
    { value: "HAIR_COLOR", label: "Hair Color & Highlights" },
    { value: "HAIR_SPA", label: "Hair Spa & Keratin" },
    { value: "FACIAL_SKINCARE", label: "Facials & Skincare" },
    { value: "MASSAGE_BODY", label: "Body Massages" },
    { value: "NAILS", label: "Nails & Care" },
    { value: "MAKEUP_BRIDAL", label: "Bridal & Party" },
    { value: "WAXING_THREADING", label: "Waxing & Threading" },
    { value: "OTHER", label: "Other Services" },
  ];

  const filteredServices = services.filter((s) => {
    if (selectedCategory === "ALL") return true;
    return s.category === selectedCategory;
  });

  return (
    <div className="space-y-6">
      {/* Top Header Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Salon Services Catalog
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Manage treatments, durations, buffer times, and pricing synchronized with the public booking website.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchServices}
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
              onClick={openAddServiceModal}
              className="gap-2 shadow-sm"
            >
              <Plus className="h-5 w-5" />
              <span>Add Service</span>
            </Button>
          )}
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-xl bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-destructive/80 hover:text-destructive"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Categories Filter Pills */}
      <div
        tabIndex={0}
        role="region"
        aria-label="Filter services by category"
        className="flex items-center gap-2 overflow-x-auto pb-2"
      >
        {categories.map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => setSelectedCategory(c.value)}
            className={`shrink-0 min-h-[38px] whitespace-nowrap px-4 py-2 rounded-full text-xs font-semibold transition-all ${
              selectedCategory === c.value
                ? "bg-primary text-primary-foreground shadow-sm"
                : "bg-card border border-border/80 text-muted-foreground hover:bg-muted"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Services Grid Cards */}
      {isLoading && services.length === 0 ? (
        <div className="py-12 text-center text-sm text-muted-foreground">
          Loading service catalog...
        </div>
      ) : filteredServices.length === 0 ? (
        <Card className="border-dashed border-border p-10 text-center">
          <p className="text-sm font-medium text-foreground">
            No services found in this category.
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Switch categories or add a new treatment to the catalog.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-5">
          {filteredServices.map((service) => (
            <Card
              key={service.id}
              className={`border transition-all ${
                service.isActive
                  ? "border-border/80 hover:border-primary/40 bg-card"
                  : "border-border/50 bg-muted/20 opacity-75"
              }`}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={service.isActive ? "default" : "outline"} className="text-[10px]">
                      {service.category.replace(/_/g, " ")}
                    </Badge>
                    {!service.isActive && (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                        Inactive
                      </Badge>
                    )}
                  </div>
                  {isOwner && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditServiceModal(service)}
                        className="h-9 w-9 flex items-center justify-center rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                        title={`Edit ${service.name}`}
                        aria-label={`Edit ${service.name}`}
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(service.id, service.isActive)}
                        className={`h-9 w-9 flex items-center justify-center rounded-lg border transition-colors ${
                          service.isActive
                            ? "border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                            : "border-border text-muted-foreground hover:bg-muted"
                        }`}
                        title={service.isActive ? "Click to Deactivate" : "Click to Activate"}
                        aria-label={
                          service.isActive
                            ? `Deactivate ${service.name}`
                            : `Activate ${service.name}`
                        }
                      >
                        <Power className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
                <CardTitle className="text-base font-bold mt-2">
                  {service.name}
                </CardTitle>
              </CardHeader>

              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground line-clamp-2">
                  {service.description || "No description provided."}
                </p>

                <div className="flex items-center justify-between pt-2 border-t border-border/60 text-sm">
                  <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
                    <Clock className="h-3.5 w-3.5 text-primary" />
                    <span>{service.durationMinutes} mins</span>
                    {service.bufferTimeMinutes > 0 && (
                      <span className="text-[10px] text-muted-foreground">
                        (+{service.bufferTimeMinutes}m buffer)
                      </span>
                    )}
                  </div>

                  <div className="text-base font-bold text-foreground">
                    {formatCurrency(service.price)}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Modal: Add Service */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-border/80 px-5 sm:px-6 py-4 bg-card shrink-0">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-bold">Add New Service</h3>
              </div>
              <button
                type="button"
                aria-label="Close add service dialog"
                onClick={() => setShowAddModal(false)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateService} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
                {formError && (
                  <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <Input
                label="Service Title"
                required
                placeholder="e.g. Keratin Smooth Therapy"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />

              <div>
                <label
                  htmlFor={newCatId}
                  className="block text-sm font-medium mb-1.5"
                >
                  Category
                </label>
                <select
                  id={newCatId}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="HAIRCUT">Haircuts & Styling</option>
                  <option value="HAIR_COLOR">Hair Color & Highlights</option>
                  <option value="HAIR_SPA">Hair Spa & Treatments</option>
                  <option value="FACIAL_SKINCARE">Facials & Skincare</option>
                  <option value="MASSAGE_BODY">Body Massages</option>
                  <option value="NAILS">Nails & Pedicure</option>
                  <option value="MAKEUP_BRIDAL">Bridal & Makeup</option>
                  <option value="WAXING_THREADING">Waxing & Threading</option>
                  <option value="OTHER">Other Services</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Duration (Minutes)"
                  type="number"
                  min={5}
                  max={480}
                  required
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                />

                <Input
                  label="Buffer Time (Minutes)"
                  type="number"
                  min={0}
                  max={60}
                  value={bufferTimeMinutes}
                  onChange={(e) => setBufferTimeMinutes(Number(e.target.value))}
                />
              </div>

              <Input
                label="Service Price (INR ₹)"
                type="number"
                min={0}
                required
                value={price}
                onChange={(e) => setPrice(Number(e.target.value))}
              />

              <div>
                <label className="block text-sm font-medium mb-1.5">
                  Service Description
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Highlights, products used, or steps in this treatment..."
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
                  Save to Catalog
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal: Edit Service (Owner Only) */}
      {isOwner && (
        <dialog
          ref={editDialogRef}
          aria-labelledby={editTitleId}
          onClose={(e) => {
            (e.currentTarget as HTMLDialogElement).returnValue = "";
            setEditingService(null);
          }}
          className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm max-h-[90dvh] overflow-y-auto text-foreground"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <div className="flex items-center gap-2">
                <Edit2 className="h-5 w-5 text-primary" />
                <h2 id={editTitleId} className="text-lg font-bold">
                  Edit Service Details
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close edit service dialog"
                onClick={() => setEditingService(null)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                aria-live="assertive"
                className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form
              onSubmit={handleUpdateService}
              aria-labelledby={editTitleId}
              className="space-y-4"
            >
              <div>
                <label htmlFor={editNameId} className="block text-sm font-medium mb-1.5">
                  Service Title <span aria-hidden="true">*</span>
                </label>
                <input
                  id={editNameId}
                  name="name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full min-h-[48px] rounded-lg border border-input bg-card px-3.5 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div>
                <label htmlFor={editCatId} className="block text-sm font-medium mb-1.5">
                  Category <span aria-hidden="true">*</span>
                </label>
                <select
                  id={editCatId}
                  name="category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[48px] rounded-lg border border-input bg-card px-3 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="HAIRCUT">Haircuts &amp; Styling</option>
                  <option value="HAIR_COLOR">Hair Color &amp; Highlights</option>
                  <option value="HAIR_SPA">Hair Spa &amp; Treatments</option>
                  <option value="FACIAL_SKINCARE">Facials &amp; Skincare</option>
                  <option value="MASSAGE_BODY">Body Massages</option>
                  <option value="NAILS">Nails &amp; Pedicure</option>
                  <option value="MAKEUP_BRIDAL">Bridal &amp; Makeup</option>
                  <option value="WAXING_THREADING">Waxing &amp; Threading</option>
                  <option value="OTHER">Other Services</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={editDurationId} className="block text-sm font-medium mb-1.5">
                    Duration (Minutes) <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id={editDurationId}
                    name="durationMinutes"
                    type="number"
                    min={5}
                    max={480}
                    required
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full min-h-[48px] rounded-lg border border-input bg-card px-3.5 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div>
                  <label htmlFor={editBufferId} className="block text-sm font-medium mb-1.5">
                    Buffer Time (Minutes)
                  </label>
                  <input
                    id={editBufferId}
                    name="bufferTimeMinutes"
                    type="number"
                    min={0}
                    max={60}
                    value={bufferTimeMinutes}
                    onChange={(e) => setBufferTimeMinutes(Number(e.target.value))}
                    className="w-full min-h-[48px] rounded-lg border border-input bg-card px-3.5 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
              </div>

              <div>
                <label htmlFor={editPriceId} className="block text-sm font-medium mb-1.5">
                  Service Price (INR &#8377;) <span aria-hidden="true">*</span>
                </label>
                <input
                  id={editPriceId}
                  name="price"
                  type="number"
                  min={0}
                  step="1"
                  required
                  value={price}
                  onChange={(e) => setPrice(Number(e.target.value))}
                  className="w-full min-h-[48px] rounded-lg border border-input bg-card px-3.5 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div>
                <label htmlFor={editDescId} className="block text-sm font-medium mb-1.5">
                  Service Description
                </label>
                <textarea
                  id={editDescId}
                  name="description"
                  rows={3}
                  maxLength={1000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Highlights, products used, or steps in this treatment..."
                  className="w-full rounded-lg border border-input bg-card p-3 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <input
                  id={editActiveId}
                  name="isActive"
                  type="checkbox"
                  checked={isActiveField}
                  onChange={(e) => setIsActiveField(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                <label htmlFor={editActiveId} className="text-sm font-medium text-foreground">
                  Active (visible and bookable in new appointments)
                </label>
              </div>

              <p className="text-[11px] text-muted-foreground">
                Changes apply to future bookings. Existing appointment records and historical invoices preserve their original pricing snapshot.
              </p>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-border/80">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEditingService(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="default" isLoading={isSubmitting}>
                  Save Changes
                </Button>
              </div>
            </form>
          </div>
        </dialog>
      )}
    </div>
  );
}

