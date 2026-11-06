"use client";

import { useState, useEffect, useCallback, useId } from "react";
import {
  Users,
  Search,
  UserPlus,
  Upload,
  RefreshCw,
  Phone,
  Calendar,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  X,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency, formatDate } from "@/lib/utils";

interface CustomerItem {
  id: string;
  name: string;
  phone: string;
  email: string;
  gender: string;
  notes: string;
  tags: string[];
  totalVisits: number;
  totalSpend: number;
  lastVisitAt: string | null;
  createdAt: string;
}

interface PaginationData {
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
}

export function CustomersView({ userRole }: { userRole?: string }) {
  const [customers, setCustomers] = useState<CustomerItem[]>([]);
  const [pagination, setPagination] = useState<PaginationData>({
    page: 1,
    limit: 20,
    totalCount: 0,
    totalPages: 1,
  });
  const [search, setSearch] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  // Modals state
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);

  // New customer form state
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newGender, setNewGender] = useState("PREFER_NOT_TO_SAY");
  const [newNotes, setNewNotes] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Bulk import state
  const [csvText, setCsvText] = useState("");
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const fetchCustomers = useCallback(
    async (pageToLoad = 1, searchQuery = search) => {
      try {
        setIsLoading(true);
        const params = new URLSearchParams({
          page: pageToLoad.toString(),
          limit: "20",
          search: searchQuery,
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
    [search]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchCustomers(1, search);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, fetchCustomers]);

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!newName.trim() || !newPhone.trim()) {
      setFormError("Name and 10-digit mobile number are required.");
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await fetch("/api/crm/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          phone: newPhone.trim(),
          email: newEmail.trim() || undefined,
          gender: newGender,
          notes: newNotes.trim() || undefined,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setFormError(json?.error?.message || "Failed to create customer");
        setIsSubmitting(false);
        return;
      }

      // Reset form
      setNewName("");
      setNewPhone("");
      setNewEmail("");
      setNewNotes("");
      setShowAddModal(false);
      fetchCustomers(1);
    } catch (err: any) {
      setFormError(err.message || "Failed to create customer");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleImportSubmit = async () => {
    if (!csvText.trim()) return;

    try {
      setIsImporting(true);
      setImportStatus(null);

      // Parse lines
      const lines = csvText.split(/\r?\n/).filter((line) => line.trim().length > 0);
      const contactsToImport: Array<{
        name: string;
        phone: string;
        email?: string;
        notes?: string;
      }> = [];

      for (const line of lines) {
        const parts = line.split(",").map((p) => p.trim());
        if (parts.length >= 2) {
          // If first line is header, skip
          if (parts[0].toLowerCase() === "name" && parts[1].toLowerCase().includes("phone")) {
            continue;
          }

          contactsToImport.push({
            name: parts[0],
            phone: parts[1],
            email: parts[2] || undefined,
            notes: parts[3] || undefined,
          });
        }
      }

      if (contactsToImport.length === 0) {
        setImportStatus("No valid rows found. Please ensure format is: Name, Phone, Email, Notes");
        setIsImporting(false);
        return;
      }

      const res = await fetch("/api/crm/customers/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contacts: contactsToImport }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        setImportStatus(
          `Success! Processed ${json.data.successfullyProcessed} contacts (${json.data.uniqueContactsHandled} unique mobile numbers).`
        );
        fetchCustomers(1);
      } else {
        setImportStatus(json?.error?.message || "Import failed");
      }
    } catch (err: any) {
      setImportStatus(err.message || "Import processing error");
    } finally {
      setIsImporting(false);
    }
  };

  const loadSample2000Contacts = () => {
    // Generates a mock batch for demonstration of high-volume ingestion
    let generated = "Name, Phone, Email, Notes\n";
    for (let i = 1; i <= 50; i++) {
      generated += `Client ${i}, 98160${(10000 + i).toString()}, client${i}@example.com, Solan Regular VIP\n`;
    }
    setCsvText(generated);
  };

  const isOwner = userRole === "OWNER";
  const newGenderId = useId();
  const csvTextareaId = useId();

  return (
    <div className="space-y-6">
      {/* Top Banner and Quick Actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Customer Management
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Browse, search, and manage clients. Total in database:{" "}
            <span className="font-semibold text-foreground">
              {pagination.totalCount}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isOwner && (
            <Button
              size="touch"
              variant="outline"
              onClick={() => {
                setCsvText("");
                setImportStatus(null);
                setShowImportModal(true);
              }}
              className="gap-2"
            >
              <Upload className="h-4 w-4" />
              <span>Import 2,000+ Contacts</span>
            </Button>
          )}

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
            <span>Add Customer</span>
          </Button>
        </div>
      </div>

      {/* Search and Filters Bar */}
      <Card className="border-border/80">
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row items-center gap-3">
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
            <Button
              variant="ghost"
              size="sm"
              onClick={() => fetchCustomers(1)}
              isLoading={isLoading}
              className="h-11 px-3 text-xs"
            >
              <RefreshCw className="h-4 w-4 mr-1.5" />
              <span>Refresh</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Customers Table */}
      <Card className="border-border/80 shadow-sm">
        <CardHeader className="border-b border-border/70 flex flex-row items-center justify-between pb-4">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-primary" />
            <CardTitle className="text-lg font-bold">Client Directory</CardTitle>
          </div>
          <span className="text-xs text-muted-foreground font-medium">
            Page {pagination.page} of {pagination.totalPages || 1}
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
                  ? `No clients matched "${search}". Try searching by partial name or mobile number.`
                  : "No customers in the database yet. Click 'Add Customer' or use the 'Import 2,000+ Contacts' button."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border/80 bg-muted/30 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    <th className="py-3.5 px-4 md:px-6">Customer Name</th>
                    <th className="py-3.5 px-4 md:px-6">Mobile Phone</th>
                    <th className="py-3.5 px-4 md:px-6">Visits</th>
                    <th className="py-3.5 px-4 md:px-6">Lifetime Spend</th>
                    <th className="py-3.5 px-4 md:px-6">Tags</th>
                    <th className="py-3.5 px-4 md:px-6">Last Visit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 text-sm">
                  {customers.map((c) => (
                    <tr
                      key={c.id}
                      className="hover:bg-muted/30 transition-colors"
                    >
                      <td className="py-4 px-4 md:px-6">
                        <p className="font-semibold text-foreground">{c.name}</p>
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
                        <span className="font-semibold text-foreground">
                          {c.totalVisits}
                        </span>
                        <span className="text-xs text-muted-foreground ml-1">
                          visits
                        </span>
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap font-semibold text-foreground">
                        {formatCurrency(c.totalSpend)}
                      </td>

                      <td className="py-4 px-4 md:px-6">
                        <div className="flex flex-wrap gap-1">
                          {c.tags.slice(0, 2).map((t, i) => (
                            <Badge
                              key={i}
                              variant="secondary"
                              className="text-[11px] py-0 px-2"
                            >
                              {t}
                            </Badge>
                          ))}
                        </div>
                      </td>

                      <td className="py-4 px-4 md:px-6 whitespace-nowrap text-xs text-muted-foreground">
                        {c.lastVisitAt ? (
                          <div className="flex items-center gap-1">
                            <Calendar className="h-3.5 w-3.5" />
                            <span>{formatDate(c.lastVisitAt)}</span>
                          </div>
                        ) : (
                          "New Client"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Pagination Controls */}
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

      {/* Modal: Add Single Customer */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <h3 className="text-lg font-bold">Add Salon Customer</h3>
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
                placeholder="e.g. Pooja Sharma"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />

              <Input
                label="Mobile Phone (10 digits)"
                required
                type="tel"
                placeholder="9816012345"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
              />

              <Input
                label="Email Address (Optional)"
                type="email"
                placeholder="pooja@example.com"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
              />

              <div>
                <label
                  htmlFor={newGenderId}
                  className="block text-sm font-medium mb-1.5"
                >
                  Gender
                </label>
                <select
                  id={newGenderId}
                  value={newGender}
                  onChange={(e) => setNewGender(e.target.value)}
                  className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
                  <option value="FEMALE">Female</option>
                  <option value="MALE">Male</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1.5">
                  Client Notes / Hair Preferences
                </label>
                <textarea
                  rows={3}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Notes on sensitivities, preferred products, or styling details..."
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

      {/* Modal: Bulk 2,000+ Contact Importer */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="w-full max-w-2xl rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-border/80 pb-3">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
                <h3 className="text-lg font-bold">Import 2,000+ Contacts</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Paste CSV records below or click &quot;Load Sample Batch&quot; to test.
              The importer normalizes Indian 10-digit mobile numbers, detects
              duplicates, and uses MongoDB batch indexing for maximum ingestion speed.
            </p>

            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Expected format: <code>Name, Phone, Email, Notes</code></span>
              <button
                type="button"
                onClick={loadSample2000Contacts}
                className="text-primary font-semibold underline hover:text-primary/80"
              >
                Load Sample 50-Contact Batch
              </button>
            </div>

            <div>
              <label htmlFor={csvTextareaId} className="sr-only">
                CSV Contact Records
              </label>
              <textarea
                id={csvTextareaId}
                rows={8}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder="Pooja Sharma, 9816012345, pooja@example.com, VIP Client&#10;Rohit Thakur, 9418056789, rohit@example.com, Haircut Regular"
                className="w-full font-mono text-xs rounded-lg border border-input bg-card p-3 focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            {importStatus && (
              <div
                className={`flex items-start gap-2 rounded-lg p-3 text-xs border ${
                  importStatus.startsWith("Success")
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-destructive/10 text-destructive border-destructive/20"
                }`}
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{importStatus}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-border/80">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowImportModal(false)}
              >
                Close
              </Button>
              <Button
                type="button"
                variant="default"
                disabled={!csvText.trim()}
                isLoading={isImporting}
                onClick={handleImportSubmit}
                className="gap-2"
              >
                <Upload className="h-4 w-4" />
                <span>Start Batch Ingestion</span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

