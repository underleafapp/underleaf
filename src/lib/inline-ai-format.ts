type TableData = { headers: string[]; rows: string[][] }
type ChartData = { title: string; labels: string[]; datasets: Array<{ label: string; data: number[] }> }

/**
 * Pure serialization helpers for inline AI on structured blocks.
 *
 * The AI contract is strict JSON (server validates it). These helpers build
 * that JSON for the request payload and render human-readable forms for the
 * diff-review UI. Markdown is display-only — it never round-trips through the
 * model.
 */

export function serializeTableForAi(data: Pick<TableData, "headers" | "rows">): string {
  return JSON.stringify({ headers: data.headers, rows: data.rows })
}

export function serializeChartForAi(
  data: Pick<ChartData, "title" | "labels" | "datasets">,
): string {
  return JSON.stringify({ title: data.title, labels: data.labels, datasets: data.datasets })
}

/**
 * Normalize AI-owned structured fields exactly as the server does before
 * validation (trims string cells/labels/title). Used to compare a validated
 * AI response against the current block state so an echo of the user's
 * data reports as a no-op instead of a spurious diff.
 */
export function normalizeStructuredData(
  context: "table" | "chart",
  data: Record<string, unknown>,
): Record<string, unknown> {
  if (context === "table") {
    const headers = Array.isArray(data.headers)
      ? data.headers.map((h) => (typeof h === "string" ? h.trim() : h))
      : data.headers
    const rows = Array.isArray(data.rows)
      ? data.rows.map((row) =>
          Array.isArray(row) ? row.map((cell) => (typeof cell === "string" ? cell.trim() : cell)) : row
        )
      : data.rows
    return { headers, rows }
  }
  const title = typeof data.title === "string" ? data.title.trim() : data.title
  const labels = Array.isArray(data.labels)
    ? data.labels.map((l) => (typeof l === "string" ? l.trim() : l))
    : data.labels
  const datasets = Array.isArray(data.datasets)
    ? data.datasets.map((ds) => {
        if (typeof ds !== "object" || ds === null || Array.isArray(ds)) return ds
        const record = ds as Record<string, unknown>
        return {
          ...record,
          label: typeof record.label === "string" ? record.label.trim() : record.label,
        }
      })
    : data.datasets
  return { title, labels, datasets }
}

function escapeTableCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>")
}

/** Render headers + rows as a GitHub-flavored markdown table for diff review. */
export function displayTable(data: Pick<TableData, "headers" | "rows">): string {
  const headers = data.headers || []
  const rows = data.rows || []
  const colCount = Math.max(headers.length, ...rows.map((r) => r?.length ?? 0), 1)
  if (colCount === 1 && headers.length === 0 && rows.length === 0) return ""

  const cells = (row: string[]) =>
    `| ${Array.from({ length: colCount }, (_, i) => escapeTableCell(row[i] ?? "")).join(" | ")} |`
  const headerRow = cells(headers)
  const separator = `| ${Array.from({ length: colCount }, () => "---").join(" | ")} |`
  const body = rows.map((r) => cells(r))
  return [headerRow, separator, ...body].join("\n")
}

/** Render a compact, readable representation of chart data for diff review. */
export function displayChart(
  data: Pick<ChartData, "title" | "labels" | "datasets">,
): string {
  const lines: string[] = []
  if (data.title) lines.push(`Title: ${data.title}`)
  if (data.labels.length) lines.push(`Labels: ${data.labels.join(", ")}`)
  for (const ds of data.datasets) {
    lines.push(`${ds.label || "Series"}: ${ds.data.join(", ")}`)
  }
  return lines.join("\n")
}

/** Join flat list bullets into a single text payload for the AI. */
export function bulletsToText(bullets: string[]): string {
  return (bullets || []).join("\n")
}

/**
 * Split an AI text payload back into list bullets. Trims each line, drops
 * trailing empty lines (a common artifact of generation), and guarantees the
 * result is never empty so the editor keeps at least one bullet row.
 */
export function textToBullets(text: string): string[] {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop()
  return lines.length > 0 ? lines : [""]
}
