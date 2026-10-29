import { z } from "zod"

/**
 * `invoice_lines` is a contract block: agents supply data only, and the
 * renderer owns layout. The limits below are the tested envelope — props
 * inside them are known to render without overflow (see the contract tests).
 */
export const INVOICE_LINES_LIMITS = Object.freeze({
  maxItems: 60,
  maxDescriptionLength: 160,
  // 60 × 100,000 × 1,000,000 stays far below 2^53 minor units.
  maxQuantity: 100_000,
  maxUnitPrice: 1_000_000,
  maxTitleLength: 80,
})

export const INVOICE_CURRENCIES = ["USD", "EUR", "GBP", "INR", "CAD", "AUD"] as const
export type InvoiceCurrency = (typeof INVOICE_CURRENCIES)[number]

const CURRENCY_SYMBOLS: Record<InvoiceCurrency, string> = {
  USD: "$", EUR: "€", GBP: "£", INR: "₹", CAD: "CA$", AUD: "A$",
}

function hasAtMostDecimals(value: number, decimals: number): boolean {
  const scaled = value * 10 ** decimals
  return Math.abs(scaled - Math.round(scaled)) < 1e-6
}

const MONEY_SCHEMA = (max: number) => z.number().finite().min(0).max(max)
  .refine((value) => hasAtMostDecimals(value, 2), "Use at most 2 decimal places")

export const INVOICE_LINE_ITEM_SCHEMA = z.object({
  description: z.string().trim().min(1).max(INVOICE_LINES_LIMITS.maxDescriptionLength),
  quantity: z.number().finite().positive().max(INVOICE_LINES_LIMITS.maxQuantity)
    .refine((value) => hasAtMostDecimals(value, 3), "Use at most 3 decimal places"),
  unitPrice: MONEY_SCHEMA(INVOICE_LINES_LIMITS.maxUnitPrice),
}).strict()

export const INVOICE_LINES_NODE_DATA_SCHEMA = z.object({
  title: z.string().max(INVOICE_LINES_LIMITS.maxTitleLength).optional(),
  currency: z.enum(INVOICE_CURRENCIES),
  items: z.array(INVOICE_LINE_ITEM_SCHEMA).min(1).max(INVOICE_LINES_LIMITS.maxItems),
  /** Percentage applied to the subtotal after discount, e.g. 18 for 18%. */
  taxRate: z.number().finite().min(0).max(100)
    .refine((value) => hasAtMostDecimals(value, 3), "Use at most 3 decimal places").optional(),
  taxLabel: z.string().trim().min(1).max(24).optional(),
  /** Absolute discount in the invoice currency, never more than the subtotal. */
  discount: MONEY_SCHEMA(INVOICE_LINES_LIMITS.maxUnitPrice).optional(),
}).passthrough().superRefine((data, context) => {
  if (data.discount === undefined) return
  if (toMinorUnits(data.discount) > computeInvoiceTotals(data).subtotalMinor) {
    context.addIssue({ code: "custom", path: ["discount"], message: "Discount cannot exceed the subtotal" })
  }
})
export type InvoiceLinesData = z.infer<typeof INVOICE_LINES_NODE_DATA_SCHEMA>
export type InvoiceLineItem = z.infer<typeof INVOICE_LINE_ITEM_SCHEMA>

export const INVOICE_LINES_EXAMPLE = Object.freeze({
  type: "invoice_lines",
  currency: "USD",
  items: [
    { description: "Design work", quantity: 10, unitPrice: 120 },
    { description: "Hosting (annual)", quantity: 1, unitPrice: 240 },
  ],
  taxRate: 8.5,
  children: [{ text: "" }],
})

function toMinorUnits(value: number): number {
  return Math.round(value * 100)
}

export interface InvoiceLineTotals {
  description: string
  quantity: number
  unitPriceMinor: number
  amountMinor: number
}

export interface InvoiceTotals {
  lines: InvoiceLineTotals[]
  subtotalMinor: number
  discountMinor: number
  taxMinor: number
  totalMinor: number
}

/**
 * Totals are computed in integer minor units with half-up rounding per line
 * and once for tax, so the editor preview, PDF, HTML and DOCX always agree.
 */
export function computeInvoiceTotals(data: Pick<InvoiceLinesData, "items" | "taxRate" | "discount">): InvoiceTotals {
  const lines = data.items.map((item) => {
    const unitPriceMinor = toMinorUnits(item.unitPrice)
    return {
      description: item.description,
      quantity: item.quantity,
      unitPriceMinor,
      amountMinor: Math.round(item.quantity * unitPriceMinor),
    }
  })
  const subtotalMinor = lines.reduce((sum, line) => sum + line.amountMinor, 0)
  const discountMinor = Math.min(toMinorUnits(data.discount ?? 0), subtotalMinor)
  const taxMinor = Math.round(((subtotalMinor - discountMinor) * (data.taxRate ?? 0)) / 100)
  return { lines, subtotalMinor, discountMinor, taxMinor, totalMinor: subtotalMinor - discountMinor + taxMinor }
}

/** Locale-independent formatting: output must not vary with the host machine. */
export function formatInvoiceMoney(minor: number, currency: InvoiceCurrency): string {
  const sign = minor < 0 ? "-" : ""
  const absolute = Math.abs(minor)
  const whole = Math.floor(absolute / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  const cents = (absolute % 100).toString().padStart(2, "0")
  return `${sign}${CURRENCY_SYMBOLS[currency]}${whole}.${cents}`
}

export function formatInvoiceQuantity(quantity: number): string {
  const fixed = quantity.toFixed(3).replace(/\.?0+$/, "")
  const [whole, fraction] = fixed.split(".")
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return fraction ? `${grouped}.${fraction}` : grouped
}

export function formatInvoiceRate(rate: number): string {
  return `${rate.toFixed(3).replace(/\.?0+$/, "")}%`
}

/** Display rows shared by every renderer so the label text never drifts. */
export function invoiceSummaryRows(data: InvoiceLinesData, totals: InvoiceTotals): Array<{ label: string; value: string; emphasis?: boolean }> {
  const rows: Array<{ label: string; value: string; emphasis?: boolean }> = [
    { label: "Subtotal", value: formatInvoiceMoney(totals.subtotalMinor, data.currency) },
  ]
  if (totals.discountMinor > 0) rows.push({ label: "Discount", value: formatInvoiceMoney(-totals.discountMinor, data.currency) })
  if (data.taxRate !== undefined && data.taxRate > 0) {
    rows.push({ label: `${data.taxLabel ?? "Tax"} (${formatInvoiceRate(data.taxRate)})`, value: formatInvoiceMoney(totals.taxMinor, data.currency) })
  }
  rows.push({ label: "Total", value: formatInvoiceMoney(totals.totalMinor, data.currency), emphasis: true })
  return rows
}
