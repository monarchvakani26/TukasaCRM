"use client";

import { useState, useEffect, useCallback, useId } from "react";
import {
  Receipt,
  Search,
  Plus,
  RefreshCw,
  Printer,
  Download,
  IndianRupee,
  CheckCircle2,
  Clock,
  AlertCircle,
  X,
  CreditCard,
  QrCode,
  Banknote,
  Globe,
  Trash2,
  Eye,
  Calendar,
  Share2,
  MessageSquare,
} from "lucide-react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency, formatDate } from "@/lib/utils";
import { InvoiceReceipt, ReceiptData } from "@/components/crm/invoice-receipt";

interface InvoiceItemRow {
  id: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  appointmentReference: string | null;
  itemsCount: number;
  items: Array<{
    description: string;
    quantity: number;
    unitPrice: number;
    amount: number;
  }>;
  subtotal: number;
  discount: number;
  discountType: "FLAT" | "PERCENTAGE";
  taxRate: number;
  taxAmount: number;
  total: number;
  paidAmount: number;
  balanceAmount: number;
  paymentStatus: "PAID" | "PARTIALLY_PAID" | "UNPAID" | "REFUNDED" | "PENDING";
  paymentMethod: string;
  createdAt: string;
  notes: string;
  receiptSentAt?: string | null;
  secureAccessToken?: string | null;
}

interface ServiceOption {
  id: string;
  name: string;
  price: number;
  durationMinutes: number;
}

interface AppointmentOption {
  id: string;
  reference: string;
  customerName: string;
  customerPhone: string;
  serviceId: string;
  serviceName: string;
  price: number;
  status: string;
  invoiceItems?: Array<{
    description: string;
    serviceId?: string;
    quantity: number;
    unitPrice: number;
  }>;
}

export function InvoicesView({ userRole }: { userRole?: string }) {
  const [invoices, setInvoices] = useState<InvoiceItemRow[]>([]);
  const [metrics, setMetrics] = useState({
    totalBilled: 0,
    totalCollected: 0,
    totalOutstanding: 0,
    totalCount: 0,
  });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 15,
    totalCount: 0,
    totalPages: 1,
  });

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [paymentMethodFilter, setPaymentMethodFilter] = useState("ALL");
  const [dateFilter, setDateFilter] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  // Available options
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [eligibleAppointments, setEligibleAppointments] = useState<AppointmentOption[]>([]);

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [activeReceiptData, setActiveReceiptData] = useState<ReceiptData | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentTargetInvoice, setPaymentTargetInvoice] = useState<InvoiceItemRow | null>(null);

  // Create Invoice Form State
  const [selectedAppointmentId, setSelectedAppointmentId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [lineItems, setLineItems] = useState<
    Array<{ description: string; serviceId?: string; quantity: number; unitPrice: number }>
  >([{ description: "", quantity: 1, unitPrice: 0 }]);
  const [discountType, setDiscountType] = useState<"FLAT" | "PERCENTAGE">("FLAT");
  const [discountValue, setDiscountValue] = useState(0);
  const [taxRate, setTaxRate] = useState(0); // 0%, 5%, 18%
  const [paymentOption, setPaymentOption] = useState<"FULL" | "PARTIAL" | "NONE">("FULL");
  const [customPaidAmount, setCustomPaidAmount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<"UPI" | "CASH" | "CARD" | "ONLINE">("UPI");
  const [invoiceNotes, setInvoiceNotes] = useState("");
  const [sendWhatsAppReceipt, setSendWhatsAppReceipt] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Membership & WhatsApp OTP Verification state inside Create Invoice modal
  const [activeMemberships, setActiveMemberships] = useState<
    Array<{
      id: string;
      customerId: string;
      membershipNumber: string;
      planName: string;
      discountType: string;
      discountValue: number;
    }>
  >([]);
  const [selectedMembershipId, setSelectedMembershipId] = useState("");
  const [billingTransactionId, setBillingTransactionId] = useState("");
  const [membershipBenefitPreview, setMembershipBenefitPreview] = useState<{
    eligible: boolean;
    reason?: string;
    discountAmount: number;
    benefitType?: string;
  } | null>(null);
  const [otpId, setOtpId] = useState("");
  const [otpCodeInput, setOtpCodeInput] = useState("");
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpSimulationHint, setOtpSimulationHint] = useState<string | null>(null);
  const [otpStatusMsg, setOtpStatusMsg] = useState<string | null>(null);
  const [isOtpBusy, setIsOtpBusy] = useState(false);

  // Collect Payment Form State
  const [collectAmount, setCollectAmount] = useState(0);
  const [collectMethod, setCollectMethod] = useState<"UPI" | "CASH" | "CARD" | "ONLINE">("UPI");
  const [collectNote, setCollectNote] = useState("");
  const [isCollecting, setIsCollecting] = useState(false);

  const isStaffOnly = userRole === "STAFF";

  const fetchInvoices = useCallback(
    async (pageToLoad = 1) => {
      try {
        setIsLoading(true);
        const params = new URLSearchParams({
          page: pageToLoad.toString(),
          limit: "15",
          search,
          status: statusFilter,
          paymentMethod: paymentMethodFilter,
        });
        if (dateFilter) params.append("date", dateFilter);

        const res = await fetch(`/api/crm/invoices?${params.toString()}`);
        const json = await res.json();
        if (json.success && json.data) {
          setInvoices(json.data.invoices);
          setMetrics(json.data.metrics);
          setPagination(json.data.pagination);
        }
      } catch (err) {
        console.error("Failed to fetch invoices:", err);
      } finally {
        setIsLoading(false);
      }
    },
    [search, statusFilter, paymentMethodFilter, dateFilter]
  );

  const fetchOptions = useCallback(async () => {
    try {
      const [srvRes, aptRes] = await Promise.all([
        fetch("/api/crm/services"),
        fetch("/api/crm/appointments?status=COMPLETED,IN_SERVICE"),
      ]);
      const srvJson = await srvRes.json();
      const aptJson = await aptRes.json();

      if (srvJson.success && srvJson.data) {
        setServices(srvJson.data.services);
      }
      if (aptJson.success && aptJson.data) {
        const fetchedApts: AppointmentOption[] = aptJson.data.appointments;
        setEligibleAppointments(fetchedApts);

        if (typeof window !== "undefined") {
          const urlParams = new URLSearchParams(window.location.search);
          const urlAptId = urlParams.get("appointmentId");
          const urlSearch = urlParams.get("search");

          if (urlSearch && !search) {
            setSearch(urlSearch);
          }

          if (urlAptId && fetchedApts && fetchedApts.length > 0) {
            const matchedApt = fetchedApts.find((a) => a.id === urlAptId);
            if (matchedApt) {
              setSelectedAppointmentId(matchedApt.id);
              setCustomerName(matchedApt.customerName);
              setCustomerPhone(matchedApt.customerPhone);
              setLineItems(
                matchedApt.invoiceItems && matchedApt.invoiceItems.length > 0
                  ? matchedApt.invoiceItems
                  : [
                      {
                        description: matchedApt.serviceName,
                        serviceId: matchedApt.serviceId,
                        quantity: 1,
                        unitPrice: matchedApt.price,
                      },
                    ]
              );
              setShowCreateModal(true);
            }
          }
        }
      }
    } catch (err) {
      console.error("Failed to fetch options for billing:", err);
    }
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchInvoices(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [fetchInvoices]);

  useEffect(() => {
    fetchOptions();
  }, [fetchOptions]);

  // Lookup active memberships whenever a 10-digit customer phone is entered in Create Invoice
  useEffect(() => {
    const digits = customerPhone.replace(/\D/g, "").slice(-10);
    if (!showCreateModal || digits.length !== 10) {
      setActiveMemberships([]);
      setSelectedMembershipId("");
      setMembershipBenefitPreview(null);
      setOtpId("");
      setOtpCodeInput("");
      setOtpVerified(false);
      setOtpSimulationHint(null);
      return;
    }

    let cancelled = false;
    fetch(`/api/crm/memberships?status=ACTIVE&search=${encodeURIComponent(digits)}`)
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        if (json.success && json.data?.memberships) {
          setActiveMemberships(json.data.memberships);
        } else {
          setActiveMemberships([]);
        }
      })
      .catch(() => {
        if (!cancelled) setActiveMemberships([]);
      });

    return () => {
      cancelled = true;
    };
  }, [customerPhone, showCreateModal]);

  // Server-side benefit calculation whenever selected membership or line items change
  useEffect(() => {
    if (!selectedMembershipId) {
      setMembershipBenefitPreview(null);
      return;
    }
    const chosen = activeMemberships.find((m) => m.id === selectedMembershipId);
    const validItems = lineItems.filter((it) => it.description.trim().length > 0);
    if (!chosen || validItems.length === 0) {
      setMembershipBenefitPreview(null);
      return;
    }

    let cancelled = false;
    fetch("/api/crm/memberships/calculate-discount", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        membershipId: chosen.id,
        customerId: chosen.customerId,
        items: validItems.map((it) => ({
          serviceId: it.serviceId || undefined,
          description: it.description.trim(),
          quantity: it.quantity || 1,
          unitPrice: Number(it.unitPrice) || 0,
        })),
      }),
    })
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        if (json.success && json.data) {
          setMembershipBenefitPreview(json.data);
        } else {
          setMembershipBenefitPreview({
            eligible: false,
            reason: json.error?.message || json.error || "Unable to compute membership discount",
            discountAmount: 0,
          });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [selectedMembershipId, activeMemberships, lineItems]);

  const handleRequestMembershipOtp = async () => {
    const chosen = activeMemberships.find((m) => m.id === selectedMembershipId);
    if (!chosen) return;
    const txId = billingTransactionId || `TX-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setBillingTransactionId(txId);
    setOtpStatusMsg(null);
    setFormError(null);
    try {
      setIsOtpBusy(true);
      const res = await fetch("/api/crm/memberships/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: chosen.customerId,
          membershipId: chosen.id,
          billingTransactionId: txId,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || json.error || "Could not send membership OTP");
      }
      setOtpId(json.data.otpId);
      setOtpVerified(false);
      setOtpSimulationHint(json.data.simulationOtp || null);
      setOtpStatusMsg("Simulated WhatsApp 6-digit OTP generated (valid 3 min).");
    } catch (err: any) {
      setFormError(err.message || "Failed to send OTP");
    } finally {
      setIsOtpBusy(false);
    }
  };

  const handleVerifyMembershipOtp = async () => {
    const chosen = activeMemberships.find((m) => m.id === selectedMembershipId);
    if (!chosen || !billingTransactionId) return;
    setOtpStatusMsg(null);
    setFormError(null);
    try {
      setIsOtpBusy(true);
      const res = await fetch("/api/crm/memberships/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          otpId: otpId || undefined,
          customerId: chosen.customerId,
          membershipId: chosen.id,
          billingTransactionId,
          otpCode: otpCodeInput,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || json.error || "Invalid OTP code");
      }
      setOtpId(json.data.otpId);
      setOtpVerified(true);
      setOtpSimulationHint(null);
      setOtpStatusMsg("OTP verified and locked to this invoice.");
    } catch (err: any) {
      setFormError(err.message || "OTP verification failed");
    } finally {
      setIsOtpBusy(false);
    }
  };

  // Handle appointment prefilling
  const handleSelectAppointment = (aptId: string) => {
    setSelectedAppointmentId(aptId);
    if (!aptId) return;

    const apt = eligibleAppointments.find((a) => a.id === aptId);
    if (apt) {
      setCustomerName(apt.customerName);
      setCustomerPhone(apt.customerPhone);
      setLineItems(
        apt.invoiceItems && apt.invoiceItems.length > 0
          ? apt.invoiceItems
          : [
              {
                description: apt.serviceName,
                serviceId: apt.serviceId,
                quantity: 1,
                unitPrice: apt.price,
              },
            ]
      );
    }
  };

  // Add line item
  const handleAddLineItem = () => {
    setLineItems([
      ...lineItems,
      { description: "", quantity: 1, unitPrice: 0 },
    ]);
  };

  // Remove line item
  const handleRemoveLineItem = (index: number) => {
    if (lineItems.length === 1) return;
    setLineItems(lineItems.filter((_, i) => i !== index));
  };

  // Service dropdown select for a row
  const handlePickServiceForItem = (index: number, serviceId: string) => {
    const selected = services.find((s) => s.id === serviceId);
    if (!selected) return;

    const updated = [...lineItems];
    updated[index] = {
      description: selected.name,
      serviceId: selected.id,
      quantity: updated[index].quantity || 1,
      unitPrice: selected.price,
    };
    setLineItems(updated);
  };

  // Live Calculations in UI (mirroring server integer-paise calculations)
  const calculateLiveTotals = () => {
    let sub = 0;
    lineItems.forEach((it) => {
      sub += (it.quantity || 1) * (it.unitPrice || 0);
    });

    let disc = 0;
    if (selectedMembershipId && membershipBenefitPreview?.eligible) {
      disc = Math.min(sub, membershipBenefitPreview.discountAmount || 0);
    } else if (discountType === "PERCENTAGE") {
      disc = Math.round((sub * Math.min(100, discountValue)) / 100);
    } else {
      disc = Math.min(sub, discountValue);
    }

    const taxable = Math.max(0, sub - disc);
    const taxAmt = Math.round((taxable * taxRate) / 100);
    const tot = taxable + taxAmt;

    let paid = 0;
    if (paymentOption === "FULL") {
      paid = tot;
    } else if (paymentOption === "PARTIAL") {
      paid = Math.min(tot, customPaidAmount);
    }

    const bal = Math.max(0, tot - paid);

    return {
      subtotal: sub,
      discount: disc,
      taxAmount: taxAmt,
      total: tot,
      paidAmount: paid,
      balanceAmount: bal,
    };
  };

  const liveTotals = calculateLiveTotals();

  // Create Invoice Submit
  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const validItems = lineItems.filter((it) => it.description.trim().length > 0);
    if (validItems.length === 0) {
      setFormError("At least one line item with description and price is required.");
      return;
    }

    if (!customerName.trim() || !customerPhone.trim()) {
      setFormError("Customer name and 10-digit mobile number are required.");
      return;
    }

    if (selectedMembershipId) {
      if (!otpVerified || !otpId || !billingTransactionId) {
        setFormError("Please request and verify the customer's 6-digit WhatsApp OTP before applying membership discount.");
        return;
      }
    }

    try {
      setIsSubmitting(true);
      const payload = {
        appointmentId: selectedAppointmentId || undefined,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        items: validItems.map((it) => ({
          description: it.description.trim(),
          serviceId: it.serviceId || undefined,
          quantity: it.quantity || 1,
          unitPrice: Number(it.unitPrice) || 0,
        })),
        discountType,
        discountValue: Number(discountValue) || 0,
        taxRate: Number(taxRate) || 0,
        paidAmount: liveTotals.paidAmount,
        paymentMethod: liveTotals.paidAmount > 0 ? paymentMethod : undefined,
        notes: invoiceNotes.trim() || undefined,
        sendWhatsAppReceipt,
        ...(selectedMembershipId
          ? {
              membershipId: selectedMembershipId,
              membershipOtpId: otpId,
              billingTransactionId,
            }
          : {}),
      };

      const res = await fetch("/api/crm/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!res.ok) {
        setFormError(json?.error?.message || "Failed to create invoice");
        setIsSubmitting(false);
        return;
      }

      // Reset Form
      setSelectedAppointmentId("");
      setCustomerName("");
      setCustomerPhone("");
      setLineItems([{ description: "", quantity: 1, unitPrice: 0 }]);
      setDiscountValue(0);
      setTaxRate(0);
      setInvoiceNotes("");
      setSelectedMembershipId("");
      setBillingTransactionId("");
      setMembershipBenefitPreview(null);
      setOtpId("");
      setOtpCodeInput("");
      setOtpVerified(false);
      setOtpSimulationHint(null);
      setOtpStatusMsg(null);
      setShowCreateModal(false);

      fetchInvoices(1);
    } catch (err: any) {
      setFormError(err.message || "Failed to create invoice");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Open Collect Payment Modal
  const openCollectPaymentModal = (inv: InvoiceItemRow) => {
    setPaymentTargetInvoice(inv);
    setCollectAmount(inv.balanceAmount);
    setCollectMethod("UPI");
    setCollectNote("");
    setShowPaymentModal(true);
  };

  // Submit Payment Collection
  const handleCollectPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentTargetInvoice) return;

    try {
      setIsCollecting(true);
      const res = await fetch(`/api/crm/invoices/${paymentTargetInvoice.id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Number(collectAmount),
          method: collectMethod,
          note: collectNote.trim() || undefined,
        }),
      });

      const json = await res.json();
      if (res.ok) {
        setShowPaymentModal(false);
        fetchInvoices(pagination.page);
      } else {
        alert(json?.error?.message || "Failed to record payment");
      }
    } catch (err: any) {
      alert(err.message || "Payment collection failed");
    } finally {
      setIsCollecting(false);
    }
  };

  const [sendingReceiptId, setSendingReceiptId] = useState<string | null>(null);

  const handleSendWhatsAppReceipt = async (invoiceId: string) => {
    try {
      setSendingReceiptId(invoiceId);
      const res = await fetch(`/api/crm/invoices/${invoiceId}/receipt`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Failed to deliver WhatsApp receipt");
        return;
      }
      alert(data.message || "WhatsApp receipt delivered successfully!");
      fetchInvoices(pagination.page);
    } catch (e) {
      alert("Network error delivering WhatsApp receipt");
    } finally {
      setSendingReceiptId(null);
    }
  };

  // Open Receipt Preview
  const openReceiptPreview = (inv: InvoiceItemRow) => {
    setActiveReceiptData({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      customerName: inv.customerName,
      customerPhone: inv.customerPhone,
      appointmentReference: inv.appointmentReference,
      items: inv.items,
      subtotal: inv.subtotal,
      discount: inv.discount,
      tax: inv.taxAmount,
      total: inv.total,
      paymentStatus: inv.paymentStatus,
      paymentMethod: inv.paymentMethod,
      createdAt: inv.createdAt,
      notes: inv.notes,
      receiptSentAt: inv.receiptSentAt,
      secureAccessToken: inv.secureAccessToken,
    });
    setShowReceiptModal(true);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "PAID":
        return <Badge variant="success">Paid in Full</Badge>;
      case "PARTIALLY_PAID":
        return <Badge variant="warning">Partially Paid</Badge>;
      case "UNPAID":
      case "PENDING":
        return <Badge variant="danger">Unpaid / Due</Badge>;
      case "REFUNDED":
        return <Badge variant="secondary">Refunded</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getPaymentMethodIcon = (method: string) => {
    switch (method) {
      case "UPI":
        return <QrCode className="h-3.5 w-3.5 text-sky-600" />;
      case "CASH":
        return <Banknote className="h-3.5 w-3.5 text-emerald-600" />;
      case "CARD":
        return <CreditCard className="h-3.5 w-3.5 text-purple-600" />;
      case "ONLINE":
        return <Globe className="h-3.5 w-3.5 text-blue-600" />;
      default:
        return null;
    }
  };

  const aptSelectId = useId();
  const discTypeSelectId = useId();
  const taxSelectId = useId();
  const payOptSelectId = useId();
  const payMethSelectId = useId();
  const collectMethSelectId = useId();

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-serif text-2xl md:text-3xl font-bold tracking-tight text-foreground">
            Billing & Invoices
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Generate tax invoices, track multi-mode payments (Cash, UPI, Card), and manage outstanding salon balances.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchInvoices(1)}
            isLoading={isLoading}
            className="gap-1.5"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Sync</span>
          </Button>

          {!isStaffOnly && (
            <Button
              size="touch"
              variant="default"
              onClick={() => {
                setFormError(null);
                setShowCreateModal(true);
              }}
              className="gap-2 shadow-sm"
            >
              <Plus className="h-4 w-4" />
              <span>Create Invoice</span>
            </Button>
          )}
        </div>
      </div>

      {/* KPI Financial Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 md:gap-5">
        <Card className="border-border/70 hover:border-primary/40 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground min-w-0">
              Total Revenue Billed
            </CardTitle>
            <div className="h-9 w-9 shrink-0 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
              <Receipt className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">
              {formatCurrency(metrics.totalBilled)}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Across {metrics.totalCount} issued invoices
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70 hover:border-primary/40 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground min-w-0">
              Total Collected (Cash/UPI)
            </CardTitle>
            <div className="h-9 w-9 shrink-0 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-600">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600">
              {formatCurrency(metrics.totalCollected)}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Directly deposited to salon accounts
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70 hover:border-primary/40 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground min-w-0">
              Outstanding Receivables
            </CardTitle>
            <div className="h-9 w-9 shrink-0 rounded-lg bg-rose-500/10 flex items-center justify-center text-rose-600">
              <Clock className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-rose-600">
              {formatCurrency(metrics.totalOutstanding)}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Unpaid and partial balances
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/70 hover:border-primary/40 transition-colors">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground min-w-0">
              Collection Rate
            </CardTitle>
            <div className="h-9 w-9 shrink-0 rounded-lg bg-salon-gold/15 flex items-center justify-center text-salon-800">
              <IndianRupee className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-foreground">
              {metrics.totalBilled > 0
                ? `${Math.round((metrics.totalCollected / metrics.totalBilled) * 100)}%`
                : "100%"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Payment realization ratio
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filter and Search Bar */}
      <Card className="border-border/80">
        <CardContent className="p-4 flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0 w-full">
            <Search className="absolute left-3.5 top-3.5 h-4 w-4 text-muted-foreground pointer-events-none" />
            <Input
              aria-label="Search invoices by invoice number or client phone"
              placeholder="Search by invoice # or client..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10 h-11 text-sm bg-background"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full xl:w-auto">
            <input
              type="date"
              aria-label="Filter by invoice date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="h-11 px-3 rounded-lg border border-input bg-card text-foreground text-xs font-medium shadow-sm"
            />

            <select
              aria-label="Filter by payment status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-11 px-3 rounded-lg border border-input bg-card text-foreground text-xs font-medium shadow-sm"
            >
              <option value="ALL">All Statuses</option>
              <option value="PAID">Paid in Full</option>
              <option value="PARTIALLY_PAID">Partially Paid</option>
              <option value="UNPAID">Unpaid / Due</option>
              <option value="REFUNDED">Refunded</option>
            </select>

            <select
              aria-label="Filter by payment method"
              value={paymentMethodFilter}
              onChange={(e) => setPaymentMethodFilter(e.target.value)}
              className="h-11 px-3 rounded-lg border border-input bg-card text-foreground text-xs font-medium shadow-sm"
            >
              <option value="ALL">All Payment Modes</option>
              <option value="UPI">UPI / QR</option>
              <option value="CASH">Cash</option>
              <option value="CARD">Debit / Credit Card</option>
              <option value="ONLINE">Online Portal</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Invoices Table */}
      <Card className="border-border/80 shadow-sm">
        <CardHeader className="border-b border-border/70 flex flex-row items-center justify-between pb-4">
          <div className="flex items-center gap-2.5">
            <Receipt className="h-5 w-5 text-primary" />
            <CardTitle className="text-lg font-bold">Issued Tax Invoices</CardTitle>
          </div>
          <span className="text-xs text-muted-foreground font-medium">
            Page {pagination.page} of {pagination.totalPages}
          </span>
        </CardHeader>

        <CardContent className="p-0">
          {invoices.length === 0 ? (
            <div className="text-center py-12 px-4">
              <Receipt className="mx-auto h-12 w-12 text-muted-foreground mb-3 opacity-40" />
              <h4 className="font-semibold text-base text-foreground">
                No invoices found
              </h4>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                No invoices matched your filter. Click &quot;Create Invoice&quot; to issue a new receipt.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="md:hidden divide-y divide-border/60">
                {invoices.map((inv) => (
                  <div key={`mob-${inv.id}`} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono font-bold text-sm text-foreground">
                          {inv.invoiceNumber}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatDate(inv.createdAt)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold text-sm text-foreground">
                          {formatCurrency(inv.total)}
                        </p>
                        <p className="text-[11px] font-semibold text-emerald-600">
                          Paid: {formatCurrency(inv.paidAmount)}
                        </p>
                        {inv.balanceAmount > 0 && (
                          <p className="text-[11px] font-bold text-rose-600">
                            Due: {formatCurrency(inv.balanceAmount)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground">{inv.customerName}</p>
                        <p className="font-mono text-muted-foreground whitespace-nowrap">
                          +91 {inv.customerPhone}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        {getStatusBadge(inv.paymentStatus)}
                        <div className="flex items-center gap-1 text-[11px] text-muted-foreground font-medium">
                          {getPaymentMethodIcon(inv.paymentMethod)}
                          <span>{inv.paymentMethod}</span>
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-muted-foreground line-clamp-1">
                      {inv.items.map((i) => i.description).join(", ")} ({inv.itemsCount} item{inv.itemsCount > 1 ? "s" : ""})
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-9 px-3 text-xs gap-1.5 flex-1"
                        onClick={() => openReceiptPreview(inv)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Receipt</span>
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        isLoading={sendingReceiptId === inv.id}
                        onClick={() => handleSendWhatsAppReceipt(inv.id)}
                        className="h-9 px-3 text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50 gap-1"
                        aria-label={`Send WhatsApp Receipt for ${inv.invoiceNumber}`}
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>WhatsApp</span>
                      </Button>

                      <a
                        href={`/api/crm/invoices/${inv.id}/pdf`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-border bg-card text-foreground hover:bg-muted shrink-0"
                        aria-label={`Download PDF for ${inv.invoiceNumber}`}
                      >
                        <Download className="h-4 w-4" />
                      </a>

                      {inv.balanceAmount > 0 && !isStaffOnly && (
                        <Button
                          size="sm"
                          variant="default"
                          className="h-9 px-3 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                          onClick={() => openCollectPaymentModal(inv)}
                        >
                          Collect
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
                aria-label="Issued tax invoices table"
                className="hidden md:block overflow-x-auto"
              >
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-border/80 bg-muted/30 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                      <th className="py-3.5 px-4 md:px-6">Invoice # & Date</th>
                      <th className="py-3.5 px-4 md:px-6">Customer</th>
                      <th className="py-3.5 px-4 md:px-6">Items Summary</th>
                      <th className="py-3.5 px-4 md:px-6">Total Billed</th>
                      <th className="py-3.5 px-4 md:px-6">Paid / Due</th>
                      <th className="py-3.5 px-4 md:px-6">Status & Mode</th>
                      <th className="py-3.5 px-4 md:px-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 text-sm">
                    {invoices.map((inv) => (
                      <tr
                        key={inv.id}
                        className="hover:bg-muted/30 transition-colors"
                      >
                        <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                          <p className="font-mono font-bold text-foreground">
                            {inv.invoiceNumber}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatDate(inv.createdAt)}
                          </p>
                          {inv.appointmentReference && (
                            <span className="text-[10px] font-mono text-muted-foreground">
                              Apt: {inv.appointmentReference}
                            </span>
                          )}
                        </td>

                        <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                          <p className="font-semibold text-foreground">
                            {inv.customerName}
                          </p>
                          <p className="text-xs text-muted-foreground font-mono whitespace-nowrap">
                            +91 {inv.customerPhone}
                          </p>
                          {inv.receiptSentAt && (
                            <span
                              className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded mt-0.5 whitespace-nowrap"
                              title={`Receipt sent via WhatsApp: ${new Date(inv.receiptSentAt).toLocaleString()}`}
                            >
                              <MessageSquare className="h-2.5 w-2.5 shrink-0" /> WhatsApp Sent
                            </span>
                          )}
                        </td>

                        <td className="py-4 px-4 md:px-6">
                          <p className="text-xs font-medium text-foreground line-clamp-1">
                            {inv.items.map((i) => i.description).join(", ")}
                          </p>
                          <span className="text-[11px] text-muted-foreground">
                            {inv.itemsCount} line item{inv.itemsCount > 1 ? "s" : ""}
                          </span>
                        </td>

                        <td className="py-4 px-4 md:px-6 whitespace-nowrap font-bold text-foreground">
                          {formatCurrency(inv.total)}
                        </td>

                        <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                          <p className="text-xs font-semibold text-emerald-600">
                            Paid: {formatCurrency(inv.paidAmount)}
                          </p>
                          {inv.balanceAmount > 0 && (
                            <p className="text-xs font-bold text-rose-600">
                              Due: {formatCurrency(inv.balanceAmount)}
                            </p>
                          )}
                        </td>

                        <td className="py-4 px-4 md:px-6 whitespace-nowrap">
                          <div className="space-y-1">
                            {getStatusBadge(inv.paymentStatus)}
                            <div className="flex items-center gap-1 text-[11px] text-muted-foreground font-medium">
                              {getPaymentMethodIcon(inv.paymentMethod)}
                              <span>{inv.paymentMethod}</span>
                            </div>
                          </div>
                        </td>

                        <td className="py-4 px-4 md:px-6 whitespace-nowrap text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              isLoading={sendingReceiptId === inv.id}
                              onClick={() => handleSendWhatsAppReceipt(inv.id)}
                              className="h-9 px-2.5 text-xs text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50"
                              title="Send WhatsApp Receipt"
                              aria-label="Send WhatsApp Receipt"
                            >
                              <MessageSquare className="h-4 w-4" />
                            </Button>

                            <Button
                              size="sm"
                              variant="outline"
                              className="h-9 px-3 text-xs gap-1"
                              onClick={() => openReceiptPreview(inv)}
                              title="View Receipt"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Receipt</span>
                            </Button>

                            <a
                              href={`/api/crm/invoices/${inv.id}/pdf`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-border bg-card text-foreground hover:bg-muted"
                              title="Download PDF"
                              aria-label="Download PDF"
                            >
                              <Download className="h-4 w-4" />
                            </a>

                            {inv.balanceAmount > 0 && !isStaffOnly && (
                              <Button
                                size="sm"
                                variant="default"
                                className="h-9 px-3 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                                onClick={() => openCollectPaymentModal(inv)}
                              >
                                Collect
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
            onClick={() => fetchInvoices(pagination.page - 1)}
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
            onClick={() => fetchInvoices(pagination.page + 1)}
          >
            Next
          </Button>
        </div>
      )}

      {/* Modal: Create Invoice & Quick Checkout */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="w-full max-w-3xl rounded-2xl border border-border bg-card shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-border/80 px-5 sm:px-6 py-4 bg-card shrink-0">
              <div className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-bold">New Tax Invoice & Checkout</h3>
              </div>
              <button
                type="button"
                aria-label="Close create invoice dialog"
                onClick={() => setShowCreateModal(false)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateInvoice} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
                {formError && (
                  <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}
              {/* Optional: Load from Appointment */}
              {eligibleAppointments.length > 0 && (
                <div className="rounded-xl border border-salon-300 bg-salon-50/70 p-3.5 space-y-1.5 dark:bg-muted/40">
                  <label htmlFor={aptSelectId} className="block text-xs font-semibold text-salon-900 uppercase tracking-wide">
                    Fast Checkout from In-Service Appointment:
                  </label>
                  <select
                    id={aptSelectId}
                    value={selectedAppointmentId}
                    onChange={(e) => handleSelectAppointment(e.target.value)}
                    className="w-full h-10 rounded-lg border border-input bg-card px-3 text-xs font-medium"
                  >
                    <option value="">-- Or bill a direct walk-in client below --</option>
                    {eligibleAppointments.map((apt) => (
                      <option key={apt.id} value={apt.id}>
                        {apt.customerName} ({apt.serviceName} - {formatCurrency(apt.price)}) • Ref: {apt.reference}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Customer Details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Customer Name"
                  required
                  placeholder="e.g. Pooja Sharma"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
                <Input
                  label="10-Digit Mobile Phone"
                  required
                  type="tel"
                  placeholder="9816012345"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                />
              </div>

              {/* Multiple Line Items Builder */}
              <div className="space-y-2 pt-2 border-t border-border/80">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Line Items (Services & Retail Products)
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddLineItem}
                    className="h-8 text-xs gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Item</span>
                  </Button>
                </div>

                <div className="space-y-2">
                  {lineItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 p-2.5 rounded-lg border border-border/70 bg-muted/20 items-end"
                    >
                      <div className="col-span-12 sm:col-span-5 space-y-1">
                        <label className="text-[11px] font-medium text-muted-foreground">
                          Item Description
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="Service name or product..."
                          value={item.description}
                          onChange={(e) => {
                            const updated = [...lineItems];
                            updated[idx].description = e.target.value;
                            setLineItems(updated);
                          }}
                          className="w-full h-9 rounded-md border border-input bg-card px-2.5 text-xs"
                        />
                        {/* Quick pick from catalog */}
                        <select
                          aria-label={`Select catalog service for item ${idx + 1}`}
                          className="w-full h-7 rounded border border-border text-[11px] bg-background text-muted-foreground mt-1"
                          onChange={(e) => handlePickServiceForItem(idx, e.target.value)}
                          defaultValue=""
                        >
                          <option value="" disabled>
                            -- Or select from catalog --
                          </option>
                          {services.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({formatCurrency(s.price)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="col-span-4 sm:col-span-2 space-y-1">
                        <label className="text-[11px] font-medium text-muted-foreground">
                          Qty
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={item.quantity}
                          onChange={(e) => {
                            const updated = [...lineItems];
                            updated[idx].quantity = Math.max(1, Number(e.target.value));
                            setLineItems(updated);
                          }}
                          className="w-full h-9 rounded-md border border-input bg-card px-2 text-xs text-center"
                        />
                      </div>

                      <div className="col-span-4 sm:col-span-2 space-y-1">
                        <label className="text-[11px] font-medium text-muted-foreground">
                          Rate (₹)
                        </label>
                        <input
                          type="number"
                          min={0}
                          required
                          value={item.unitPrice}
                          onChange={(e) => {
                            const updated = [...lineItems];
                            updated[idx].unitPrice = Math.max(0, Number(e.target.value));
                            setLineItems(updated);
                          }}
                          className="w-full h-9 rounded-md border border-input bg-card px-2 text-xs text-right"
                        />
                      </div>

                      <div className="col-span-3 sm:col-span-2 text-right">
                        <p className="text-[11px] text-muted-foreground">Amount</p>
                        <p className="h-9 flex items-center justify-end font-bold text-xs text-foreground font-mono">
                          {formatCurrency((item.quantity || 1) * (item.unitPrice || 0))}
                        </p>
                      </div>

                      <div className="col-span-1 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveLineItem(idx)}
                          disabled={lineItems.length === 1}
                          className="h-9 w-9 flex items-center justify-center text-muted-foreground hover:text-destructive disabled:opacity-30"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Active Membership & WhatsApp OTP Redemption Block */}
              {activeMemberships.length > 0 && (
                <div className="p-3.5 rounded-xl border border-primary/30 bg-primary/5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-foreground">
                      Membership Discount &amp; OTP Verification
                    </p>
                    {otpVerified && <Badge variant="success">OTP Verified</Badge>}
                  </div>
                  <select
                    value={selectedMembershipId}
                    onChange={(e) => {
                      setSelectedMembershipId(e.target.value);
                      setOtpId("");
                      setOtpCodeInput("");
                      setOtpVerified(false);
                      setOtpSimulationHint(null);
                      setOtpStatusMsg(null);
                      setBillingTransactionId(`TX-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
                    }}
                    className="w-full h-9 rounded-lg border border-input bg-card px-2.5 text-xs font-medium"
                  >
                    <option value="">-- Do not apply membership discount --</option>
                    {activeMemberships.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.membershipNumber} — {m.planName} (
                        {m.discountType === "PERCENTAGE"
                          ? `${m.discountValue}% off`
                          : `${formatCurrency(m.discountValue)} off`}
                        )
                      </option>
                    ))}
                  </select>

                  {selectedMembershipId && membershipBenefitPreview && (
                    <div className="text-xs space-y-2">
                      {membershipBenefitPreview.eligible ? (
                        <>
                          <p className="font-semibold text-emerald-700">
                            Server-verified discount eligible: -{formatCurrency(membershipBenefitPreview.discountAmount)} (
                            {membershipBenefitPreview.benefitType})
                          </p>
                          {!otpVerified && (
                            <div className="flex flex-wrap items-center gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={handleRequestMembershipOtp}
                                isLoading={isOtpBusy}
                                className="h-8 text-xs"
                              >
                                {otpId ? "Resend WhatsApp OTP" : "Send WhatsApp OTP"}
                              </Button>
                              {otpId && (
                                <>
                                  <input
                                    type="text"
                                    maxLength={6}
                                    value={otpCodeInput}
                                    onChange={(e) => setOtpCodeInput(e.target.value.replace(/\D/g, ""))}
                                    placeholder="6-digit OTP"
                                    className="w-28 h-8 rounded-md border border-input bg-card px-2 text-xs font-mono text-center"
                                  />
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={handleVerifyMembershipOtp}
                                    isLoading={isOtpBusy}
                                    className="h-8 text-xs"
                                  >
                                    Verify OTP
                                  </Button>
                                </>
                              )}
                            </div>
                          )}
                          {otpSimulationHint && (
                            <p className="text-[11px] font-mono bg-amber-100 text-amber-900 px-2.5 py-1 rounded">
                              Authorized Demo Simulation OTP: <strong>{otpSimulationHint}</strong>
                            </p>
                          )}
                          {otpStatusMsg && <p className="text-[11px] text-muted-foreground">{otpStatusMsg}</p>}
                        </>
                      ) : (
                        <p className="text-rose-700">
                          Not eligible: {membershipBenefitPreview.reason}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Discount & Tax Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border/80">
                <div className="space-y-1.5">
                  <label htmlFor={discTypeSelectId} className="block text-xs font-semibold text-muted-foreground uppercase">
                    Discount / Promo
                  </label>
                  <div className="flex gap-2">
                    <select
                      id={discTypeSelectId}
                      value={discountType}
                      disabled={Boolean(selectedMembershipId && membershipBenefitPreview?.eligible)}
                      onChange={(e) => setDiscountType(e.target.value as any)}
                      className="h-10 rounded-lg border border-input bg-card px-2.5 text-xs font-medium disabled:opacity-50"
                    >
                      <option value="FLAT">Flat ₹ Discount</option>
                      <option value="PERCENTAGE">% Percentage</option>
                    </select>
                    <input
                      type="number"
                      aria-label="Discount Value"
                      min={0}
                      disabled={Boolean(selectedMembershipId && membershipBenefitPreview?.eligible)}
                      value={
                        selectedMembershipId && membershipBenefitPreview?.eligible
                          ? membershipBenefitPreview.discountAmount
                          : discountValue
                      }
                      onChange={(e) => setDiscountValue(Number(e.target.value))}
                      className="flex-1 h-10 rounded-lg border border-input bg-card px-3 text-xs font-semibold text-right disabled:opacity-50"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor={taxSelectId} className="block text-xs font-semibold text-muted-foreground uppercase">
                    GST / Tax Rate (Configurable)
                  </label>
                  <select
                    id={taxSelectId}
                    value={taxRate}
                    onChange={(e) => setTaxRate(Number(e.target.value))}
                    className="w-full h-10 rounded-lg border border-input bg-card px-3 text-xs font-medium"
                  >
                    <option value={0}>0% - Tax Exempt / Non-GST</option>
                    <option value={5}>5% - Composition / Minor Rate</option>
                    <option value={18}>18% - Standard Indian Salon GST (9% CGST + 9% SGST)</option>
                  </select>
                </div>
              </div>

              {/* Real-Time Live Financial Calculation Summary */}
              <div className="rounded-xl border border-border/90 bg-muted/30 p-4 space-y-1.5 text-xs">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal:</span>
                  <span className="font-mono font-medium">{formatCurrency(liveTotals.subtotal)}</span>
                </div>
                {liveTotals.discount > 0 && (
                  <div className="flex justify-between text-emerald-600 font-medium">
                    <span>Discount:</span>
                    <span className="font-mono">-{formatCurrency(liveTotals.discount)}</span>
                  </div>
                )}
                {liveTotals.taxAmount > 0 && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>Tax Amount ({taxRate}%):</span>
                    <span className="font-mono">+{formatCurrency(liveTotals.taxAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-bold text-foreground pt-2 border-t border-border/80">
                  <span>Grand Total:</span>
                  <span className="font-mono">{formatCurrency(liveTotals.total)}</span>
                </div>
              </div>

              {/* Payment Collection Toggle */}
              <div className="space-y-2 pt-2 border-t border-border/80">
                <label htmlFor={payOptSelectId} className="block text-xs font-semibold uppercase text-muted-foreground">
                  Payment Collection at Checkout
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    id={payOptSelectId}
                    value={paymentOption}
                    onChange={(e) => setPaymentOption(e.target.value as any)}
                    className="h-10 rounded-lg border border-input bg-card px-3 text-xs font-medium"
                  >
                    <option value="FULL">Collect Full Amount Now ({formatCurrency(liveTotals.total)})</option>
                    <option value="PARTIAL">Collect Partial Payment</option>
                    <option value="NONE">Mark as Unpaid / Bill Later</option>
                  </select>

                  {paymentOption !== "NONE" && (
                    <select
                      id={payMethSelectId}
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as any)}
                      className="h-10 rounded-lg border border-input bg-card px-3 text-xs font-medium"
                    >
                      <option value="UPI">UPI / QR Code</option>
                      <option value="CASH">Cash Payment</option>
                      <option value="CARD">Debit / Credit Card</option>
                      <option value="ONLINE">Online Portal</option>
                    </select>
                  )}
                </div>

                {paymentOption === "PARTIAL" && (
                  <div className="mt-2">
                    <Input
                      label="Amount Collected Now (₹)"
                      type="number"
                      min={1}
                      max={liveTotals.total}
                      value={customPaidAmount}
                      onChange={(e) => setCustomPaidAmount(Number(e.target.value))}
                    />
                    <p className="text-xs text-rose-600 font-bold mt-1">
                      Remaining Balance Due: {formatCurrency(liveTotals.total - customPaidAmount)}
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-border/80">
                <input
                  type="checkbox"
                  id="send_whatsapp_receipt_chk"
                  checked={sendWhatsAppReceipt}
                  onChange={(e) => setSendWhatsAppReceipt(e.target.checked)}
                  className="h-4 w-4 rounded border-input text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <label
                  htmlFor="send_whatsapp_receipt_chk"
                  className="text-xs font-medium text-foreground cursor-pointer flex items-center gap-1.5 select-none"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Send digital receipt to client on WhatsApp (+91 {customerPhone || "phone"})</span>
                </label>
              </div>
              </div>

              <div className="flex items-center justify-end gap-3 px-5 sm:px-6 py-4 border-t border-border/80 bg-card shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="default"
                  size="touch"
                  isLoading={isSubmitting}
                  className="font-semibold shadow-sm"
                >
                  Issue Invoice & Complete
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: View & Print Receipt */}
      {showReceiptModal && activeReceiptData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="w-full max-w-xl rounded-2xl border border-border bg-card shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-border/80 px-5 sm:px-6 py-4 bg-card shrink-0">
              <h3 className="text-base font-bold">Salon Receipt Preview</h3>
              <button
                type="button"
                aria-label="Close receipt preview"
                onClick={() => setShowReceiptModal(false)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto flex-1">
              <InvoiceReceipt
                data={activeReceiptData}
                onReceiptSent={() => fetchInvoices(pagination.page)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal: Collect Payment for Unpaid Balance */}
      {showPaymentModal && paymentTargetInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in-50">
          <div className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-border/80 px-5 sm:px-6 py-4 bg-card shrink-0">
              <h3 className="text-base font-bold truncate pr-2">
                Collect Payment for #{paymentTargetInvoice.invoiceNumber}
              </h3>
              <button
                type="button"
                aria-label="Close payment modal"
                onClick={() => setShowPaymentModal(false)}
                className="h-9 w-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">

            <div className="rounded-xl border border-border/80 bg-muted/20 p-3 space-y-1 text-xs">
              <p className="font-semibold text-foreground">
                Client: {paymentTargetInvoice.customerName}
              </p>
              <p className="text-muted-foreground">
                Total Billed: {formatCurrency(paymentTargetInvoice.total)}
              </p>
              <p className="text-rose-600 font-bold">
                Outstanding Balance Due: {formatCurrency(paymentTargetInvoice.balanceAmount)}
              </p>
            </div>

            <form onSubmit={handleCollectPaymentSubmit} className="space-y-4">
              <Input
                label="Payment Amount (₹)"
                required
                type="number"
                min={0.01}
                max={paymentTargetInvoice.balanceAmount}
                value={collectAmount}
                onChange={(e) => setCollectAmount(Number(e.target.value))}
              />

              <div>
                <label htmlFor={collectMethSelectId} className="block text-sm font-medium mb-1.5">
                  Payment Method
                </label>
                <select
                  id={collectMethSelectId}
                  value={collectMethod}
                  onChange={(e) => setCollectMethod(e.target.value as any)}
                  className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm font-medium"
                >
                  <option value="UPI">UPI / QR Code</option>
                  <option value="CASH">Cash</option>
                  <option value="CARD">Debit / Credit Card</option>
                  <option value="ONLINE">Online Portal</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1.5">
                  Payment Reference / Note (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Google Pay UTR: 4892..."
                  value={collectNote}
                  onChange={(e) => setCollectNote(e.target.value)}
                  className="w-full h-11 rounded-lg border border-input bg-card px-3 text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-border/80">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setShowPaymentModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="default"
                  size="touch"
                  isLoading={isCollecting}
                >
                  Record Payment
                </Button>
              </div>
            </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

