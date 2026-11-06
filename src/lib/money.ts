/**
 * Integer Paise Precision Money Utility for Tukasa Salon CRM
 * Prevents IEEE 754 floating point rounding errors in salon billing calculations.
 * 1 INR = 100 Paise
 */

export function toPaise(rupees: number): number {
  if (isNaN(rupees) || !isFinite(rupees)) return 0;
  return Math.round(rupees * 100);
}

export function toRupees(paise: number): number {
  if (isNaN(paise) || !isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

export interface CalculateLineItemInput {
  quantity: number;
  unitPrice: number;
  description?: string;
  [key: string]: any;
}

export interface CalculatedInvoiceFinancials {
  subtotal: number;
  subtotalPaise: number;
  discount: number;
  discountPaise: number;
  taxableAmount: number;
  taxableAmountPaise: number;
  taxRate: number;
  taxAmount: number;
  taxAmountPaise: number;
  total: number;
  totalPaise: number;
  paidAmount: number;
  paidAmountPaise: number;
  balanceAmount: number;
  balanceAmountPaise: number;
  paymentStatus: "PAID" | "PARTIALLY_PAID" | "UNPAID";
}

/**
 * Perform server-side integer-paise financial calculations for an invoice
 */
export function calculateInvoiceFinancials(
  items: CalculateLineItemInput[],
  discountType: "FLAT" | "PERCENTAGE" = "FLAT",
  discountValue: number = 0,
  taxRate: number = 0, // Configurable tax % (0 = no tax, 5 = 5%, 18 = 18%, etc.)
  paidAmountInput: number = 0
): CalculatedInvoiceFinancials {
  // 1. Calculate subtotal in integer paise
  let subtotalPaise = 0;
  for (const item of items) {
    const qty = Math.max(1, Math.floor(item.quantity || 1));
    const pricePaise = Math.max(0, toPaise(item.unitPrice || 0));
    subtotalPaise += qty * pricePaise;
  }

  // 2. Calculate discount in integer paise
  let discountPaise = 0;
  const safeDiscountVal = Math.max(0, discountValue || 0);

  if (discountType === "PERCENTAGE") {
    const clampedPercent = Math.min(100, safeDiscountVal);
    discountPaise = Math.round((subtotalPaise * clampedPercent) / 100);
  } else {
    // FLAT discount in rupees
    discountPaise = Math.min(subtotalPaise, toPaise(safeDiscountVal));
  }

  // 3. Taxable base in paise
  const taxableAmountPaise = Math.max(0, subtotalPaise - discountPaise);

  // 4. Configurable tax in paise
  const safeTaxRate = Math.max(0, Math.min(100, taxRate || 0));
  const taxAmountPaise = Math.round((taxableAmountPaise * safeTaxRate) / 100);

  // 5. Total amount in paise
  const totalPaise = taxableAmountPaise + taxAmountPaise;

  // 6. Paid amount in paise
  const paidAmountPaise = Math.min(totalPaise, Math.max(0, toPaise(paidAmountInput || 0)));
  const balanceAmountPaise = Math.max(0, totalPaise - paidAmountPaise);

  // 7. Derive exact payment status
  let paymentStatus: "PAID" | "PARTIALLY_PAID" | "UNPAID" = "UNPAID";
  if (paidAmountPaise >= totalPaise && totalPaise > 0) {
    paymentStatus = "PAID";
  } else if (paidAmountPaise > 0 && paidAmountPaise < totalPaise) {
    paymentStatus = "PARTIALLY_PAID";
  }

  return {
    subtotal: toRupees(subtotalPaise),
    subtotalPaise,
    discount: toRupees(discountPaise),
    discountPaise,
    taxableAmount: toRupees(taxableAmountPaise),
    taxableAmountPaise,
    taxRate: safeTaxRate,
    taxAmount: toRupees(taxAmountPaise),
    taxAmountPaise,
    total: toRupees(totalPaise),
    totalPaise,
    paidAmount: toRupees(paidAmountPaise),
    paidAmountPaise,
    balanceAmount: toRupees(balanceAmountPaise),
    balanceAmountPaise,
    paymentStatus,
  };
}
