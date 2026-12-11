import React from "react";
import {
  Document,
  Page,
  Text,
  View,
  StyleSheet,
  Font,
} from "@react-pdf/renderer";
import { formatCurrency, formatDate } from "@/lib/utils";
import { siteConfig } from "@/config/site";

// Register custom hyphenation callback to prevent word-splitting and avoid Node 24 ESM subpath resolution issues
Font.registerHyphenationCallback((word) => [word]);

const styles = StyleSheet.create({
  page: {
    padding: 36,
    fontFamily: "Helvetica",
    fontSize: 9,
    color: "#292524",
    backgroundColor: "#FFFFFF",
  },
  headerContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottomWidth: 1.5,
    borderBottomColor: "#846356",
    paddingBottom: 16,
    marginBottom: 20,
  },
  salonName: {
    fontFamily: "Helvetica-Bold",
    fontSize: 18,
    color: "#432E26",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  salonSub: {
    fontSize: 8,
    color: "#78716C",
    marginTop: 2,
    textTransform: "uppercase",
  },
  salonAddress: {
    fontSize: 8,
    color: "#57534E",
    marginTop: 4,
    maxWidth: 220,
    lineHeight: 1.3,
  },
  invoiceTitleBlock: {
    alignItems: "flex-end",
  },
  invoiceTitle: {
    fontFamily: "Helvetica-Bold",
    fontSize: 16,
    color: "#846356",
  },
  invoiceNumber: {
    fontFamily: "Helvetica-Bold",
    fontSize: 10,
    color: "#1C1917",
    marginTop: 3,
  },
  statusBadge: {
    marginTop: 4,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 4,
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    backgroundColor: "#F5F5F4",
    color: "#1C1917",
  },
  infoSection: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 20,
    backgroundColor: "#FAFAF9",
    padding: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "#E7E5E4",
  },
  infoCol: {
    flexDirection: "column",
  },
  infoLabel: {
    fontSize: 7,
    fontFamily: "Helvetica-Bold",
    color: "#78716C",
    textTransform: "uppercase",
    marginBottom: 2,
  },
  infoValue: {
    fontSize: 9,
    fontFamily: "Helvetica-Bold",
    color: "#1C1917",
  },
  infoSub: {
    fontSize: 8,
    color: "#57534E",
    marginTop: 1,
  },
  table: {
    width: "100%",
    marginBottom: 20,
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#432E26",
    color: "#FFFFFF",
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 4,
  },
  tableHeaderCell: {
    fontSize: 8,
    fontFamily: "Helvetica-Bold",
    textTransform: "uppercase",
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#F5F5F4",
    paddingVertical: 8,
    paddingHorizontal: 8,
  },
  colDesc: {
    flex: 5,
  },
  colQty: {
    flex: 1.5,
    textAlign: "center",
  },
  colRate: {
    flex: 2,
    textAlign: "right",
  },
  colAmt: {
    flex: 2,
    textAlign: "right",
  },
  summarySection: {
    flexDirection: "row",
    justifyContent: "flex-end",
    marginBottom: 30,
  },
  summaryBlock: {
    width: 220,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 3,
  },
  summaryLabel: {
    fontSize: 8,
    color: "#57534E",
  },
  summaryValue: {
    fontSize: 8,
    fontFamily: "Helvetica",
    color: "#1C1917",
  },
  grandTotalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1.5,
    borderTopColor: "#846356",
    borderBottomWidth: 1.5,
    borderBottomColor: "#846356",
    paddingVertical: 6,
    marginTop: 4,
    marginBottom: 4,
  },
  grandTotalLabel: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    color: "#432E26",
  },
  grandTotalValue: {
    fontSize: 11,
    fontFamily: "Helvetica-Bold",
    color: "#432E26",
  },
  footer: {
    position: "absolute",
    bottom: 30,
    left: 36,
    right: 36,
    borderTopWidth: 1,
    borderTopColor: "#E7E5E4",
    paddingTop: 10,
    textAlign: "center",
  },
  footerThanks: {
    fontFamily: "Helvetica-Bold",
    fontSize: 9,
    color: "#846356",
  },
  footerText: {
    fontSize: 7,
    color: "#A8A29E",
    marginTop: 2,
  },
});

export interface PdfInvoiceProps {
  invoice: {
    invoiceNumber: string;
    customer: {
      name: string;
      phone: string;
      email?: string;
      address?: string;
    };
    appointmentReference?: string | null;
    items: Array<{
      description: string;
      quantity: number;
      unitPrice: number;
      amount: number;
    }>;
    subtotal: number;
    discount: number;
    taxRate?: number;
    taxAmount: number;
    total: number;
    paidAmount: number;
    balanceAmount: number;
    paymentStatus: string;
    paymentMethod?: string;
    createdAt: string;
    notes?: string;
  };
}

export function InvoicePdfDocument({ invoice }: PdfInvoiceProps) {
  const cgst = invoice.taxAmount > 0 ? invoice.taxAmount / 2 : 0;
  const sgst = invoice.taxAmount > 0 ? invoice.taxAmount / 2 : 0;

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        {/* Salon Branding Header */}
        <View style={styles.headerContainer}>
          <View>
            <Text style={styles.salonName}>Tukasa Salon & Spa</Text>
            <Text style={styles.salonSub}>Chembur, Mumbai • Premium Salon</Text>
            <Text style={styles.salonAddress}>
              {siteConfig.contact.address}
              {"\n"}Phone: {siteConfig.contact.phone} | GSTIN: 02AAACT1234F1Z5
            </Text>
          </View>

          <View style={styles.invoiceTitleBlock}>
            <Text style={styles.invoiceTitle}>TAX INVOICE</Text>
            <Text style={styles.invoiceNumber}>#{invoice.invoiceNumber}</Text>
            <Text style={styles.statusBadge}>{invoice.paymentStatus}</Text>
          </View>
        </View>

        {/* Customer and Invoice Information */}
        <View style={styles.infoSection}>
          <View style={styles.infoCol}>
            <Text style={styles.infoLabel}>Billed To:</Text>
            <Text style={styles.infoValue}>{invoice.customer.name}</Text>
            <Text style={styles.infoSub}>+91 {invoice.customer.phone}</Text>
            {invoice.customer.email && (
              <Text style={styles.infoSub}>{invoice.customer.email}</Text>
            )}
            {invoice.customer.address && (
              <Text style={styles.infoSub}>{invoice.customer.address}</Text>
            )}
          </View>

          <View style={styles.infoCol}>
            <Text style={styles.infoLabel}>Invoice Date:</Text>
            <Text style={styles.infoValue}>{formatDate(invoice.createdAt)}</Text>
            <Text style={[styles.infoLabel, { marginTop: 6 }]}>Payment Mode:</Text>
            <Text style={styles.infoValue}>{invoice.paymentMethod || "CASH"}</Text>
            {invoice.appointmentReference && (
              <>
                <Text style={[styles.infoLabel, { marginTop: 6 }]}>Appointment:</Text>
                <Text style={styles.infoSub}>{invoice.appointmentReference}</Text>
              </>
            )}
          </View>
        </View>

        {/* Itemized Table */}
        <View style={styles.table}>
          <View style={styles.tableHeader}>
            <Text style={[styles.tableHeaderCell, styles.colDesc]}>
              Description / Service
            </Text>
            <Text style={[styles.tableHeaderCell, styles.colQty]}>Qty</Text>
            <Text style={[styles.tableHeaderCell, styles.colRate]}>Rate (Rs.)</Text>
            <Text style={[styles.tableHeaderCell, styles.colAmt]}>Amount (Rs.)</Text>
          </View>

          {invoice.items.map((item, idx) => (
            <View key={idx} style={styles.tableRow}>
              <Text style={[styles.colDesc, { fontFamily: "Helvetica-Bold" }]}>
                {item.description}
              </Text>
              <Text style={styles.colQty}>{item.quantity}</Text>
              <Text style={styles.colRate}>{item.unitPrice.toFixed(2)}</Text>
              <Text style={[styles.colAmt, { fontFamily: "Helvetica-Bold" }]}>
                {item.amount.toFixed(2)}
              </Text>
            </View>
          ))}
        </View>

        {/* Summary Block */}
        <View style={styles.summarySection}>
          <View style={styles.summaryBlock}>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Subtotal:</Text>
              <Text style={styles.summaryValue}>Rs. {invoice.subtotal.toFixed(2)}</Text>
            </View>

            {invoice.discount > 0 && (
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: "#16A34A" }]}>
                  Discount Applied:
                </Text>
                <Text style={[styles.summaryValue, { color: "#16A34A" }]}>
                  - Rs. {invoice.discount.toFixed(2)}
                </Text>
              </View>
            )}

            {invoice.taxAmount > 0 && (
              <>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>
                    CGST ({invoice.taxRate ? (invoice.taxRate / 2).toFixed(1) : 0}%):
                  </Text>
                  <Text style={styles.summaryValue}>Rs. {cgst.toFixed(2)}</Text>
                </View>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryLabel}>
                    SGST ({invoice.taxRate ? (invoice.taxRate / 2).toFixed(1) : 0}%):
                  </Text>
                  <Text style={styles.summaryValue}>Rs. {sgst.toFixed(2)}</Text>
                </View>
              </>
            )}

            <View style={styles.grandTotalRow}>
              <Text style={styles.grandTotalLabel}>Grand Total:</Text>
              <Text style={styles.grandTotalValue}>Rs. {invoice.total.toFixed(2)}</Text>
            </View>

            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Paid Amount:</Text>
              <Text style={[styles.summaryValue, { fontFamily: "Helvetica-Bold" }]}>
                Rs. {invoice.paidAmount.toFixed(2)}
              </Text>
            </View>

            {invoice.balanceAmount > 0 && (
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: "#DC2626", fontFamily: "Helvetica-Bold" }]}>
                  Balance Due:
                </Text>
                <Text style={[styles.summaryValue, { color: "#DC2626", fontFamily: "Helvetica-Bold" }]}>
                  Rs. {invoice.balanceAmount.toFixed(2)}
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={styles.footerThanks}>Thank you for choosing Tukasa Salon!</Text>
          <Text style={styles.footerText}>
            For queries, please contact support@tukasa.salon or call +91 98000 00000.
          </Text>
          <Text style={styles.footerText}>Computer generated tax invoice • Valid without signature</Text>
        </View>
      </Page>
    </Document>
  );
}
