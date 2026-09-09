import { serializedSize } from "./limits"
import { z } from "zod"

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

/** JSON Schema understood by provider-native structured-output APIs. */
export type StructuredJsonSchema = Record<string, unknown>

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

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error }
}

const tableCellSchema = z.string().trim().max(MAX_CELL_CHARS)
export const STRUCTURED_TABLE_SCHEMA = z.object({
  headers: z.array(tableCellSchema).max(MAX_TABLE_COLS).optional().default([]),
  rows: z.array(z.array(tableCellSchema).max(MAX_TABLE_COLS)).max(MAX_TABLE_ROWS).optional().default([]),
}).superRefine((table, ctx) => {
  if (table.headers.length === 0 && table.rows.length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "must include at least one header or one row" })
    return
  }
  const columnCount = table.headers.length > 0 ? table.headers.length : table.rows[0]?.length ?? 0
  for (let index = 0; index < table.rows.length; index++) {
    if (table.rows[index].length !== columnCount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rows", index],
        message: `row ${index + 1} has ${table.rows[index].length} columns but expected ${columnCount}`,
      })
    }
  }
})

const chartDatasetSchema = z.object({
  label: z.string().trim(),
  data: z.array(z.number().finite()),
})
export const STRUCTURED_CHART_SCHEMA = z.object({
  title: z.string().trim().max(500).optional().default(""),
  labels: z.array(z.string().trim()).min(1).max(MAX_CHART_LABELS),
  datasets: z.array(chartDatasetSchema).min(1).max(MAX_CHART_DATASETS),
}).superRefine((chart, ctx) => {
  for (let index = 0; index < chart.datasets.length; index++) {
    const dataset = chart.datasets[index]
    if (dataset.data.length !== chart.labels.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["datasets", index, "data"],
        message: `dataset "${dataset.label}" has ${dataset.data.length} data points but expected ${chart.labels.length}`,
      })
    }
    for (const value of dataset.data) {
      if (Math.abs(value) > MAX_CHART_MAGNITUDE) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["datasets", index, "data"],
          message: `dataset "${dataset.label}" contains a value exceeding ±${MAX_CHART_MAGNITUDE}`,
        })
        break
      }
    }
  }
})

/**
 * Provider schemas intentionally contain only JSON-schema features supported
 * by Gemini responseJsonSchema and OpenAI strict json_schema. Normalization
 * and cross-field checks remain in the Zod schemas above.
 */
export const STRUCTURED_TABLE_JSON_SCHEMA: StructuredJsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    headers: { type: "array", maxItems: MAX_TABLE_COLS, items: { type: "string", maxLength: MAX_CELL_CHARS } },
    rows: { type: "array", maxItems: MAX_TABLE_ROWS, items: { type: "array", maxItems: MAX_TABLE_COLS, items: { type: "string", maxLength: MAX_CELL_CHARS } } },
  },
  required: ["headers", "rows"],
}

export const STRUCTURED_CHART_JSON_SCHEMA: StructuredJsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    title: { type: "string", maxLength: 500 },
    labels: { type: "array", minItems: 1, maxItems: MAX_CHART_LABELS, items: { type: "string" } },
    datasets: {
      type: "array",
      minItems: 1,
      maxItems: MAX_CHART_DATASETS,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          label: { type: "string" },
          data: { type: "array", maxItems: MAX_CHART_LABELS, items: { type: "number", minimum: -MAX_CHART_MAGNITUDE, maximum: MAX_CHART_MAGNITUDE } },
        },
        required: ["label", "data"],
      },
    },
  },
  required: ["title", "labels", "datasets"],
}

export function structuredJsonSchema(context: StructuredContext): StructuredJsonSchema {
  return context === "table" ? STRUCTURED_TABLE_JSON_SCHEMA : STRUCTURED_CHART_JSON_SCHEMA
}

function parseStructuredRecord(context: StructuredContext, value: unknown): StructuredResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return fail(context === "table"
      ? "expected a JSON object with 'headers' and 'rows' arrays"
      : "expected a JSON object with 'title', 'labels', and 'datasets'")
  }

  if (context === "table") {
    const parsed = STRUCTURED_TABLE_SCHEMA.safeParse(value)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const raw = value as Record<string, unknown>
      const path = issue.path
      if (path.length === 0 && issue.code === "custom") return fail(issue.message)
      if (path[0] === "headers") {
        if (issue.code === "too_big" && path.length === 1) return fail(`'headers' has ${Array.isArray(raw.headers) ? raw.headers.length : 0} columns; maximum is ${MAX_TABLE_COLS}`)
        if (issue.code === "invalid_type") return fail("'headers' must be an array of strings")
        if (path.length > 1 && issue.code === "too_big") return fail(`a header exceeds ${MAX_CELL_CHARS} characters`)
      }
      if (path[0] === "rows") {
        if (issue.code === "too_big" && path.length === 1) return fail(`table has ${Array.isArray(raw.rows) ? raw.rows.length : 0} rows; maximum is ${MAX_TABLE_ROWS}`)
        if (issue.code === "invalid_type" && path.length === 1) return fail("'rows' must be an array of rows")
        const row = Number(path[1]) + 1
        if (path.length === 2 && issue.code === "invalid_type") return fail(`row ${row} must be an array of strings`)
        if (path.length === 2 && issue.code === "too_big") return fail(`row ${row} has ${Array.isArray((raw.rows as unknown[])[row - 1]) ? ((raw.rows as unknown[])[row - 1] as unknown[]).length : 0} columns; maximum is ${MAX_TABLE_COLS}`)
        if (path.length >= 3 && issue.code === "invalid_type") return fail(`row ${row} must be an array of strings`)
        if (path.length >= 3 && issue.code === "too_big") return fail(`row ${row} has a cell exceeding ${MAX_CELL_CHARS} characters`)
        if (issue.code === "custom") return fail(issue.message)
      }
      return fail(issue.message)
    }
    if (serializedSize(parsed.data) > MAX_STRUCTURED_DATA) return fail("result is too large")
    return { ok: true, data: parsed.data as Record<string, unknown> }
  }

  const parsed = STRUCTURED_CHART_SCHEMA.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const raw = value as Record<string, unknown>
    const path = issue.path
    if (path[0] === "title") return fail(issue.code === "invalid_type" ? "'title' must be a string" : "'title' exceeds 500 characters")
    if (path[0] === "labels") {
      if (issue.code === "too_small") return fail("'labels' must contain at least one label")
      if (issue.code === "too_big") return fail(`'labels' has ${Array.isArray(raw.labels) ? raw.labels.length : 0} entries; maximum is ${MAX_CHART_LABELS}`)
      return fail("'labels' must be an array of strings")
    }
    if (path[0] === "datasets") {
      if (issue.code === "too_small") return fail("'datasets' must contain at least one dataset")
      if (issue.code === "too_big") return fail(`'datasets' has ${Array.isArray(raw.datasets) ? raw.datasets.length : 0} entries; maximum is ${MAX_CHART_DATASETS}`)
      if (path.length === 1 && issue.code === "invalid_type") return fail("'datasets' must be an array")
      const datasetIndex = Number(path[1])
      if (path[2] === "label") return fail(`dataset ${datasetIndex + 1} 'label' must be a string`)
      if (path[2] === "data") {
        if (issue.code === "custom") return fail(issue.message)
        return fail(`dataset ${datasetIndex + 1} 'data' must be an array of numbers`)
      }
      if (path.length === 2 && issue.code === "invalid_type") return fail(`dataset ${datasetIndex + 1} must be an object with 'label' and 'data'`)
    }
    return fail(issue.message)
  }

  const data = {
    ...parsed.data,
    datasets: parsed.data.datasets.map((dataset, index) => ({
      ...dataset,
      label: dataset.label || `Series ${index + 1}`,
    })),
  }
  if (serializedSize(data) > MAX_STRUCTURED_DATA) return fail("result is too large")
  return { ok: true, data: data as Record<string, unknown> }
}

export function parseStructuredOutput(context: StructuredContext, raw: string): StructuredResult {
  const value = extractJson(raw)
  if (value === null) return fail("the AI response was not valid JSON")
  return parseStructuredRecord(context, value)
}
