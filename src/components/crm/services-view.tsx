"use client";

import { useState, useEffect, useCallback, useId } from "react";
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

  // New service state
  const [name, setName] = useState("");
  const [category, setCategory] = useState("HAIRCUT");
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [bufferTimeMinutes, setBufferTimeMinutes] = useState(10);
  const [price, setPrice] = useState(850);
  const [description, setDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isOwner = userRole === "OWNER";
  const newCatId = useId();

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
    try {
      await fetch(`/api/crm/services/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !currentStatus }),
      });
      fetchServices();
    } catch (err) {
      console.error("Failed to toggle service status:", err);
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
              onClick={() => {
                setFormError(null);
                setShowAddModal(true);
              }}
              className="gap-2 shadow-sm"
            >
              <Plus className="h-5 w-5" />
              <span>Add Service</span>
            </Button>
          )}
        </div>
      </div>

      {/* Categories Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
        {categories.map((c) => (
          <button
            key={c.value}
            type="button"
            onClick={() => setSelectedCategory(c.value)}
            className={`whitespace-nowrap px-4 py-2 rounded-full text-xs font-semibold transition-all ${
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
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5">
        {filteredServices.map((service) => (
          <Card
            key={service.id}
            className={`border transition-all ${
              service.isActive
                ? "border-border/80 hover:border-primary/40 bg-card"
                : "border-border/50 bg-muted/20 opacity-70"
            }`}
          >
            <CardHeader className="pb-3">
              <div className="flex items-start justify-between gap-2">
                <Badge variant={service.isActive ? "default" : "outline"} className="text-[10px]">
                  {service.category.replace("_", " ")}
                </Badge>
                {isOwner && (
                  <button
                    type="button"
                    onClick={() => handleToggleActive(service.id, service.isActive)}
                    className={`p-1.5 rounded-lg border transition-colors ${
                      service.isActive
                        ? "border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100"
                        : "border-border text-muted-foreground hover:bg-muted"
                    }`}
                    title={service.isActive ? "Click to Deactivate" : "Click to Activate"}
                  >
                    <Power className="h-3.5 w-3.5" />
                  </button>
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

      {/* Modal: Add Service */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-bold">Add New Service</h3>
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

            <form onSubmit={handleCreateService} className="space-y-4">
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

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-border/80">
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
    </div>
  );
}

