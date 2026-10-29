import {
  INVOICE_LINES_NODE_DATA_SCHEMA,
  computeInvoiceTotals,
  formatInvoiceMoney,
  formatInvoiceQuantity,
  invoiceSummaryRows,
} from "@underleaf/document-core/invoice-lines"

const cellStyle = { padding: "4px 6px", borderBottom: "1px solid #dcdcdc" } as const
const numericStyle = { ...cellStyle, textAlign: "right", whiteSpace: "nowrap" } as const
const headStyle = { ...cellStyle, borderBottom: "1px solid #374151", fontWeight: 600 } as const

/**
 * One HTML projection of `invoice_lines`, shared by the editor preview and
 * the HTML/DOCX exporters. Inline styles keep it portable into Word.
 */
export function InvoiceLinesTable({ element }: { element: Record<string, unknown> }) {
  const parsed = INVOICE_LINES_NODE_DATA_SCHEMA.safeParse(element)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return <p role="alert">Invalid invoice lines{issue.path.length ? ` at ${issue.path.join(".")}` : ""}: {issue.message}</p>
  }
  const data = parsed.data
  const totals = computeInvoiceTotals(data)
  return (
    <div>
      {data.title ? <p style={{ fontWeight: 600, margin: "0 0 4px" }}>{data.title}</p> : null}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ borderTop: "1px solid #374151" }}>
            <th scope="col" style={{ ...headStyle, textAlign: "left" }}>Description</th>
            <th scope="col" style={{ ...headStyle, textAlign: "right" }}>Qty</th>
            <th scope="col" style={{ ...headStyle, textAlign: "right" }}>Unit price</th>
            <th scope="col" style={{ ...headStyle, textAlign: "right" }}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {totals.lines.map((line, index) => (
            <tr key={index}>
              <td style={cellStyle}>{line.description}</td>
              <td style={numericStyle}>{formatInvoiceQuantity(line.quantity)}</td>
              <td style={numericStyle}>{formatInvoiceMoney(line.unitPriceMinor, data.currency)}</td>
              <td style={numericStyle}>{formatInvoiceMoney(line.amountMinor, data.currency)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          {invoiceSummaryRows(data, totals).map((row) => (
            <tr key={row.label} style={row.emphasis ? { fontWeight: 600 } : undefined}>
              <td colSpan={3} style={{ padding: "3px 6px", textAlign: "right", borderTop: row.emphasis ? "1px solid #374151" : undefined }}>{row.label}</td>
              <td style={{ padding: "3px 6px", textAlign: "right", whiteSpace: "nowrap", borderTop: row.emphasis ? "1px solid #374151" : undefined }}>{row.value}</td>
            </tr>
          ))}
        </tfoot>
      </table>
    </div>
  )
}
