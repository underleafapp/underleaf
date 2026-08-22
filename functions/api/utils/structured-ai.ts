import { serializedSize } from "./limits"

export type StructuredContext = "table" | "chart"

export const MAX_TABLE_ROWS = 200
export const MAX_TABLE_COLS = 30
export const MAX_CELL_CHARS = 500
export const MAX_CHART_LABELS = 50
export const MAX_CHART_DATASETS = 10
export const MAX_CHART_MAGNITUDE = 1e9
export const MAX_STRUCTURED_DATA = 64_000
export const MAX_STRUCTURED_ATTEMPTS = 2

export type StructuredResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string }

const LABEL_PREFIX = /^(?:json|table|chart|data|output|result|answer|solution)\s*:\s*/i

function tryParse(value: string): unknown | null {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

/**
 * Extract the first JSON value from a model response. Handles bare JSON,
 * fenced code blocks (```json ... ```), leading labels ("Here is the table:"),
 * and prose wrapping (scans for the first balanced {…} / […] region).
 * Returns `null` when no parseable JSON is present.
 */
export function extractJson(raw: string): unknown | null {
  if (typeof raw !== "string") return null
  let out = raw.trim()
  if (!out) return null

  const fence = out.match(/^```[^\n]*\n([\s\S]*?)\n?```$/)
  if (fence) {
    out = fence[1].trim()
  } else if (out.startsWith("```") && out.endsWith("```")) {
    out = out.slice(3, -3).trim()
  }

  let guard = 0
  while (LABEL_PREFIX.test(out) && guard < 5) {
    out = out.replace(LABEL_PREFIX, "")
    guard++
  }

  const direct = tryParse(out)
  if (direct !== null) return direct

  return extractBalancedJson(out)
}

function parseBalancedCandidate(source: string, start: number, open: "{" | "["): unknown | null {
  const close = open === "{" ? "}" : "]"
  let depth = 0
  let inString = false
  let escaped = false

  for (let i = start; i < source.length; i++) {
    const ch = source[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === "\\") escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') {
      inString = true
      continue
    }
    if (ch === open) depth++
    else if (ch === close) {
      depth--
      if (depth === 0) return tryParse(source.slice(start, i + 1))
    }
  }
  return null
}

function extractBalancedJson(source: string): unknown | null {
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (ch !== "{" && ch !== "[") continue
    const parsed = parseBalancedCandidate(source, i, ch)
    if (parsed !== null) return parsed
  }
  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((x) => typeof x === "string")
}

function isNumberArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((x) => typeof x === "number" && Number.isFinite(x))
}

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error }
}

function parseTable(value: unknown): StructuredResult {
  if (!isRecord(value)) {
    return fail("expected a JSON object with 'headers' and 'rows' arrays")
  }

  let headers: string[] = []
  if (value.headers !== undefined) {
    if (!isStringArray(value.headers)) return fail("'headers' must be an array of strings")
    headers = value.headers.map((h) => h.trim())
    if (headers.length > MAX_TABLE_COLS) {
      return fail(`'headers' has ${headers.length} columns; maximum is ${MAX_TABLE_COLS}`)
    }
    for (const h of headers) {
      if (h.length > MAX_CELL_CHARS) {
        return fail(`a header exceeds ${MAX_CELL_CHARS} characters`)
      }
    }
  }

  let rows: string[][] = []
  if (value.rows !== undefined) {
    if (!Array.isArray(value.rows)) return fail("'rows' must be an array of rows")
    for (let i = 0; i < value.rows.length; i++) {
      const row = value.rows[i]
      if (!isStringArray(row)) return fail(`row ${i + 1} must be an array of strings`)
      if (row.length > MAX_TABLE_COLS) {
        return fail(`row ${i + 1} has ${row.length} columns; maximum is ${MAX_TABLE_COLS}`)
      }
    }
    rows = (value.rows as string[][]).map((row) => row.map((cell) => cell.trim()))
  }

  if (rows.length > MAX_TABLE_ROWS) {
    return fail(`table has ${rows.length} rows; maximum is ${MAX_TABLE_ROWS}`)
  }

  const colCount = headers.length > 0 ? headers.length : rows[0]?.length ?? 0
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].length !== colCount) {
      return fail(`row ${i + 1} has ${rows[i].length} columns but expected ${colCount}`)
    }
    for (const cell of rows[i]) {
      if (cell.length > MAX_CELL_CHARS) {
        return fail(`row ${i + 1} has a cell exceeding ${MAX_CELL_CHARS} characters`)
      }
    }
  }

  if (headers.length === 0 && rows.length === 0) {
    return fail("must include at least one header or one row")
  }

  const data = { headers, rows }
  if (serializedSize(data) > MAX_STRUCTURED_DATA) return fail("result is too large")
  return { ok: true, data }
}

function parseChart(value: unknown): StructuredResult {
  if (!isRecord(value)) {
    return fail("expected a JSON object with 'title', 'labels', and 'datasets'")
  }

  if (value.title !== undefined && typeof value.title !== "string") {
    return fail("'title' must be a string")
  }
  const title = typeof value.title === "string" ? value.title.trim() : ""
  if (title.length > 500) return fail("'title' exceeds 500 characters")

  if (!isStringArray(value.labels)) return fail("'labels' must be an array of strings")
  const labels = value.labels.map((l) => l.trim())
  if (labels.length === 0) return fail("'labels' must contain at least one label")
  if (labels.length > MAX_CHART_LABELS) {
    return fail(`'labels' has ${labels.length} entries; maximum is ${MAX_CHART_LABELS}`)
  }

  if (!Array.isArray(value.datasets)) return fail("'datasets' must be an array")
  if (value.datasets.length === 0) return fail("'datasets' must contain at least one dataset")
  if (value.datasets.length > MAX_CHART_DATASETS) {
    return fail(`'datasets' has ${value.datasets.length} entries; maximum is ${MAX_CHART_DATASETS}`)
  }

  const datasets: { label: string; data: number[] }[] = []
  for (let i = 0; i < value.datasets.length; i++) {
    const ds = value.datasets[i]
    if (!isRecord(ds)) {
      return fail(`dataset ${i + 1} must be an object with 'label' and 'data'`)
    }
    if (typeof ds.label !== "string") {
      return fail(`dataset ${i + 1} 'label' must be a string`)
    }
    if (!isNumberArray(ds.data)) {
      return fail(`dataset ${i + 1} 'data' must be an array of numbers`)
    }
    const data = ds.data as number[]
    if (data.length !== labels.length) {
      return fail(`dataset "${ds.label}" has ${data.length} data points but expected ${labels.length}`)
    }
    for (const v of data) {
      if (Math.abs(v) > MAX_CHART_MAGNITUDE) {
        return fail(`dataset "${ds.label}" contains a value exceeding ±${MAX_CHART_MAGNITUDE}`)
      }
    }
    datasets.push({ label: ds.label.trim() || `Series ${i + 1}`, data })
  }

  const data = { title, labels, datasets }
  if (serializedSize(data) > MAX_STRUCTURED_DATA) return fail("result is too large")
  return { ok: true, data }
}

export function parseStructuredOutput(context: StructuredContext, raw: string): StructuredResult {
  const value = extractJson(raw)
  if (value === null) return fail("the AI response was not valid JSON")
  return context === "table" ? parseTable(value) : parseChart(value)
}
