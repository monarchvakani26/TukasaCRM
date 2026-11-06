"use client";

import React, { useRef, useState } from "react";
import { Scissors, Printer, Download, CheckCircle2, MessageSquare, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/utils";
import { siteConfig } from "@/config/site";

export interface ReceiptItem {
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface ReceiptData {
  id?: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  appointmentReference?: string | null;
  items: ReceiptItem[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paymentStatus: string;
  paymentMethod?: string;
  paidAt?: string | null;
  createdAt: string;
  notes?: string;
  receiptSentAt?: string | null;
  secureAccessToken?: string | null;
}

export function InvoiceReceipt({
  data,
  onReceiptSent,
}: {
  data: ReceiptData;
  onReceiptSent?: () => void;
}) {
  const receiptRef = useRef<HTMLDivElement>(null);
  const [isSendingWhatsApp, setIsSendingWhatsApp] = useState(false);
  const [sentAt, setSentAt] = useState<string | null>(data.receiptSentAt || null);

  const handlePrint = () => {
    window.print();
  };

  const handleSendWhatsApp = async () => {
    if (!data.id) return;
    try {
      setIsSendingWhatsApp(true);
      const res = await fetch(`/api/crm/invoices/${data.id}/receipt`, {
        method: "POST",
      });
      const resData = await res.json();
      if (!res.ok) {
        alert(resData.error || "Failed to send WhatsApp receipt");
        return;
      }
      setSentAt(resData.data?.receiptSentAt || new Date().toISOString());
      alert(resData.data?.message || "WhatsApp receipt delivered successfully!");
      if (onReceiptSent) onReceiptSent();
    } catch (e) {
      alert("Network error sending WhatsApp receipt");
    } finally {
      setIsSendingWhatsApp(false);
    }
  };

  // Indian GST breakdown: Split 50% CGST and 50% SGST
  const cgst = data.tax > 0 ? data.tax / 2 : 0;
  const sgst = data.tax > 0 ? data.tax / 2 : 0;

  return (
    <div className="space-y-4">
      {/* Action Bar (Hidden during print) */}
      <div className="flex items-center justify-between border-b border-border/80 pb-3 print:hidden">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          <span className="text-sm font-semibold text-foreground">
            Official Receipt Preview
          </span>
        </div>

        <div className="flex items-center gap-2">
          {data.id && (
            <Button
              size="sm"
              variant="outline"
              isLoading={isSendingWhatsApp}
              onClick={handleSendWhatsApp}
              className={`gap-1.5 shadow-sm text-xs ${
                sentAt ? "text-emerald-700 border-emerald-300 bg-emerald-50" : "text-emerald-600 hover:bg-emerald-50"
              }`}
              title="Deliver digital receipt to customer's WhatsApp"
            >
              <MessageSquare className="h-4 w-4" />
              <span>{sentAt ? "WhatsApp Delivered" : "Send WhatsApp"}</span>
            </Button>
          )}

          <Button
            size="sm"
            variant="default"
            onClick={handlePrint}
            className="gap-1.5 shadow-sm"
          >
            <Printer className="h-4 w-4" />
            <span>Print Receipt</span>
          </Button>
        </div>
      </div>

      {/* Printable Receipt Paper Container */}
      <div
        ref={receiptRef}
        className="receipt-container mx-auto w-full max-w-md rounded-xl border border-border/80 bg-white p-6 shadow-sm text-neutral-900 font-sans print:border-none print:shadow-none print:max-w-none print:p-0"
      >
        {/* Salon Branding Header */}
        <div className="text-center border-b border-dashed border-neutral-300 pb-4">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-900 text-white mb-2">
            <Scissors className="h-5 w-5" />
          </div>
          <h2 className="font-serif text-xl font-bold tracking-tight uppercase">
            Tukasa Salon & Spa
          </h2>
          <p className="text-xs text-neutral-600 mt-0.5">
            {siteConfig.contact.address}
          </p>
          <p className="text-xs text-neutral-600">
            Tel: {siteConfig.contact.phone} • GSTIN: 02AAACT1234F1Z5
          </p>
        </div>

        {/* Invoice Meta */}
        <div className="py-3 border-b border-dashed border-neutral-300 text-xs space-y-1">
          <div className="flex justify-between font-mono font-bold">
            <span>INVOICE #{data.invoiceNumber}</span>
            <span>{data.paymentStatus}</span>
          </div>
          <div className="flex justify-between text-neutral-600">
            <span>Date: {formatDate(data.createdAt)}</span>
            <span>Mode: {data.paymentMethod || "CASH"}</span>
          </div>
          {data.appointmentReference && (
            <div className="flex justify-between text-neutral-500 font-mono text-[11px]">
              <span>Appointment:</span>
              <span>{data.appointmentReference}</span>
            </div>
          )}
        </div>

        {/* Customer Details */}
        <div className="py-3 border-b border-dashed border-neutral-300 text-xs">
          <p className="font-semibold text-neutral-800">
            Client: <span className="font-bold">{data.customerName}</span>
          </p>
          <p className="text-neutral-600 font-mono">
            Mobile: +91 {data.customerPhone}
          </p>
          {data.customerAddress && (
            <p className="text-neutral-500">{data.customerAddress}</p>
          )}
        </div>

        {/* Itemized Services & Products */}
        <div className="py-3 border-b border-dashed border-neutral-300 text-xs">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-neutral-200 text-neutral-500 font-semibold uppercase text-[10px]">
                <th className="pb-1.5">Item / Treatment</th>
                <th className="pb-1.5 text-center">Qty</th>
                <th className="pb-1.5 text-right">Rate</th>
                <th className="pb-1.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {data.items.map((item, idx) => (
                <tr key={idx} className="text-neutral-800">
                  <td className="py-2 pr-2 font-medium">{item.description}</td>
                  <td className="py-2 text-center text-neutral-600">
                    {item.quantity}
                  </td>
                  <td className="py-2 text-right text-neutral-600 font-mono">
                    {formatCurrency(item.unitPrice)}
                  </td>
                  <td className="py-2 text-right font-semibold font-mono">
                    {formatCurrency(item.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Financial Summary */}
        <div className="py-3 border-b border-dashed border-neutral-300 text-xs space-y-1.5">
          <div className="flex justify-between text-neutral-600">
            <span>Subtotal:</span>
            <span className="font-mono">{formatCurrency(data.subtotal)}</span>
          </div>

          {data.discount > 0 && (
            <div className="flex justify-between text-emerald-700 font-medium">
              <span>Discount / Promo:</span>
              <span className="font-mono">-{formatCurrency(data.discount)}</span>
            </div>
          )}

          {data.tax > 0 && (
            <>
              <div className="flex justify-between text-neutral-600 text-[11px]">
                <span>CGST (9%):</span>
                <span className="font-mono">{formatCurrency(cgst)}</span>
              </div>
              <div className="flex justify-between text-neutral-600 text-[11px]">
                <span>SGST (9%):</span>
                <span className="font-mono">{formatCurrency(sgst)}</span>
              </div>
            </>
          )}

          <div className="flex justify-between text-base font-bold text-neutral-900 pt-1.5 border-t border-neutral-200">
            <span>GRAND TOTAL:</span>
            <span className="font-mono">{formatCurrency(data.total)}</span>
          </div>
        </div>

        {/* Footer & Thank You Message */}
        <div className="pt-4 text-center text-xs text-neutral-600 space-y-1">
          <p className="font-semibold">Thank you for visiting Tukasa Salon!</p>
          <p className="text-[11px] text-neutral-500">
            We look forward to serving you again soon.
          </p>
          <p className="text-[10px] text-neutral-400 font-mono mt-2">
            *** System Generated Tax Invoice ***
          </p>
        </div>
      </div>
    </div>
  );
}

