// @vitest-environment node
import { describe, expect, it } from "vitest"
import {
  extractJson,
  parseStructuredOutput,
  MAX_CELL_CHARS,
  MAX_CHART_DATASETS,
  MAX_CHART_LABELS,
  MAX_CHART_MAGNITUDE,
  MAX_TABLE_COLS,
  MAX_TABLE_ROWS,
} from "./structured-ai"

describe("extractJson", () => {
  it("parses bare objects and arrays", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 })
    expect(extractJson('[1,2,3]')).toEqual([1, 2, 3])
  })

  it("parses JSON inside a language-tagged code fence", () => {
    expect(extractJson('```json\n{"headers":["A"],"rows":[["1"]]}\n```')).toEqual({
      headers: ["A"],
      rows: [["1"]],
    })
  })

  it("parses JSON inside an untagged code fence", () => {
    expect(extractJson('```\n["a","b"]\n```')).toEqual(["a", "b"])
  })

  it("strips common leading model labels case-insensitively", () => {
    expect(extractJson('Answer: RESULT: json: {"ok":true}')).toEqual({ ok: true })
  })

  it("extracts a balanced object from surrounding prose", () => {
    expect(extractJson('Here is the requested value: {"a":{"b":2}}. Hope that helps.')).toEqual({
      a: { b: 2 },
    })
  })

  it("does not treat braces or brackets inside JSON strings as structure", () => {
    expect(extractJson('prefix {"text":"literal } ] { and \\\"quoted\\\""} suffix')).toEqual({
      text: 'literal } ] { and "quoted"',
    })
  })

  it("returns primitives when the entire response is valid JSON", () => {
    expect(extractJson('42')).toBe(42)
    expect(extractJson('true')).toBe(true)
    expect(extractJson('"hello"')).toBe("hello")
  })

  it("returns null for empty, unbalanced, and non-JSON output", () => {
    expect(extractJson("")).toBeNull()
    expect(extractJson("   ")).toBeNull()
    expect(extractJson("no structured value here")).toBeNull()
    expect(extractJson('prefix {"a":1')).toBeNull()
  })
})

describe("parseStructuredOutput table", () => {
  it("normalizes whitespace in headers and cells", () => {
    const result = parseStructuredOutput("table", JSON.stringify({
      headers: [" Name ", " Score "],
      rows: [[" Alice ", " 10 "]],
    }))
    expect(result).toEqual({
      ok: true,
      data: { headers: ["Name", "Score"], rows: [["Alice", "10"]] },
    })
  })

  it("allows rows without headers and infers the column count from the first row", () => {
    expect(parseStructuredOutput("table", JSON.stringify({ rows: [["a", "b"], ["c", "d"]] }))).toEqual({
      ok: true,
      data: { headers: [], rows: [["a", "b"], ["c", "d"]] },
    })
  })

  it("allows headers without rows", () => {
    expect(parseStructuredOutput("table", JSON.stringify({ headers: ["A", "B"] }))).toEqual({
      ok: true,
      data: { headers: ["A", "B"], rows: [] },
    })
  })

  it("rejects an empty table", () => {
    const result = parseStructuredOutput("table", '{"headers":[],"rows":[]}')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("at least one")
  })

  it("rejects non-string headers and cells", () => {
    expect(parseStructuredOutput("table", '{"headers":[1],"rows":[]}').ok).toBe(false)
    expect(parseStructuredOutput("table", '{"headers":["A"],"rows":[[1]]}').ok).toBe(false)
  })

  it("rejects ragged rows", () => {
    const result = parseStructuredOutput("table", JSON.stringify({
      headers: ["A", "B"],
      rows: [["1", "2"], ["3"]],
    }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("expected 2")
  })

  it("accepts exactly the row and column limits", () => {
    const headers = Array.from({ length: MAX_TABLE_COLS }, (_, i) => `h${i}`)
    const row = Array.from({ length: MAX_TABLE_COLS }, (_, i) => String(i))
    const rows = Array.from({ length: MAX_TABLE_ROWS }, () => row)
    const result = parseStructuredOutput("table", JSON.stringify({ headers, rows }))
    expect(result.ok).toBe(true)
  })

  it("rejects one row or column beyond the limits", () => {
    const tooManyHeaders = Array.from({ length: MAX_TABLE_COLS + 1 }, (_, i) => `h${i}`)
    expect(parseStructuredOutput("table", JSON.stringify({ headers: tooManyHeaders })).ok).toBe(false)

    const tooManyRows = Array.from({ length: MAX_TABLE_ROWS + 1 }, () => ["x"])
    expect(parseStructuredOutput("table", JSON.stringify({ rows: tooManyRows })).ok).toBe(false)
  })

  it("accepts a cell exactly at the character cap and rejects cap plus one", () => {
    const exact = "x".repeat(MAX_CELL_CHARS)
    const over = "x".repeat(MAX_CELL_CHARS + 1)
    expect(parseStructuredOutput("table", JSON.stringify({ rows: [[exact]] })).ok).toBe(true)
    expect(parseStructuredOutput("table", JSON.stringify({ rows: [[over]] })).ok).toBe(false)
  })

  it("rejects an oversized result even when its shape is otherwise valid", () => {
    const cell = "é".repeat(MAX_CELL_CHARS)
    const headers = Array.from({ length: MAX_TABLE_COLS }, (_, i) => `h${i}`)
    const rows = Array.from({ length: MAX_TABLE_ROWS }, () => Array(MAX_TABLE_COLS).fill(cell))
    const result = parseStructuredOutput("table", JSON.stringify({ headers, rows }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("too large")
  })
})

describe("parseStructuredOutput chart", () => {
  it("normalizes title, labels, and dataset labels", () => {
    const result = parseStructuredOutput("chart", JSON.stringify({
      title: " Revenue ",
      labels: [" Jan ", " Feb "],
      datasets: [{ label: " Sales ", data: [1, 2] }],
    }))
    expect(result).toEqual({
      ok: true,
      data: {
        title: "Revenue",
        labels: ["Jan", "Feb"],
        datasets: [{ label: "Sales", data: [1, 2] }],
      },
    })
  })

  it("defaults a missing title to empty string", () => {
    const result = parseStructuredOutput("chart", JSON.stringify({
      labels: ["A"],
      datasets: [{ label: "D", data: [1] }],
    }))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data.title).toBe("")
  })

  it("fills empty dataset labels with stable series names so accepted proposals stay editable", () => {
    const result = parseStructuredOutput("chart", JSON.stringify({
      title: "",
      labels: ["A"],
      datasets: [{ label: "", data: [1] }, { label: "   ", data: [2] }],
    }))
    expect(result).toEqual({
      ok: true,
      data: {
        title: "",
        labels: ["A"],
        datasets: [{ label: "Series 1", data: [1] }, { label: "Series 2", data: [2] }],
      },
    })
  })

  it("rejects missing or empty labels and datasets", () => {
    expect(parseStructuredOutput("chart", '{"datasets":[]}').ok).toBe(false)
    expect(parseStructuredOutput("chart", '{"labels":[],"datasets":[{"label":"D","data":[]}]}').ok).toBe(false)
    expect(parseStructuredOutput("chart", '{"labels":["A"],"datasets":[]}').ok).toBe(false)
  })

  it("rejects dataset lengths that do not match labels", () => {
    const result = parseStructuredOutput("chart", JSON.stringify({
      labels: ["A", "B"],
      datasets: [{ label: "D", data: [1] }],
    }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("expected 2")
  })

  it("rejects NaN-like non-numbers, infinities, and strings", () => {
    const base = { labels: ["A"], datasets: [{ label: "D", data: ["1"] }] }
    expect(parseStructuredOutput("chart", JSON.stringify(base)).ok).toBe(false)
    expect(parseStructuredOutput("chart", '{"labels":["A"],"datasets":[{"label":"D","data":[null]}]}').ok).toBe(false)
  })

  it("accepts the exact magnitude boundary and rejects one beyond it", () => {
    const exact = { labels: ["A", "B"], datasets: [{ label: "D", data: [MAX_CHART_MAGNITUDE, -MAX_CHART_MAGNITUDE] }] }
    const over = { labels: ["A"], datasets: [{ label: "D", data: [MAX_CHART_MAGNITUDE + 1] }] }
    expect(parseStructuredOutput("chart", JSON.stringify(exact)).ok).toBe(true)
    expect(parseStructuredOutput("chart", JSON.stringify(over)).ok).toBe(false)
  })

  it("accepts exactly the label and dataset count limits", () => {
    const labels = Array.from({ length: MAX_CHART_LABELS }, (_, i) => `L${i}`)
    const datasets = Array.from({ length: MAX_CHART_DATASETS }, (_, i) => ({
      label: `D${i}`,
      data: Array(MAX_CHART_LABELS).fill(i),
    }))
    expect(parseStructuredOutput("chart", JSON.stringify({ labels, datasets })).ok).toBe(true)
  })

  it("rejects one label or dataset beyond the limits", () => {
    const labels = Array.from({ length: MAX_CHART_LABELS + 1 }, (_, i) => `L${i}`)
    expect(parseStructuredOutput("chart", JSON.stringify({
      labels,
      datasets: [{ label: "D", data: Array(labels.length).fill(1) }],
    })).ok).toBe(false)

    const validLabels = ["A"]
    const datasets = Array.from({ length: MAX_CHART_DATASETS + 1 }, (_, i) => ({ label: `D${i}`, data: [i] }))
    expect(parseStructuredOutput("chart", JSON.stringify({ labels: validLabels, datasets })).ok).toBe(false)
  })

  it("rejects a title above 500 characters", () => {
    const result = parseStructuredOutput("chart", JSON.stringify({
      title: "x".repeat(501),
      labels: ["A"],
      datasets: [{ label: "D", data: [1] }],
    }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("500")
  })

  it("returns a JSON-specific error when no JSON value can be extracted", () => {
    expect(parseStructuredOutput("chart", "I could not make a chart")).toEqual({
      ok: false,
      error: "the AI response was not valid JSON",
    })
  })
})
