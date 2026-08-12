// @vitest-environment node
import { describe, it, expect } from "vitest"
import { extractJson, parseStructuredOutput } from "./utils/structured-ai"

describe("extractJson", () => {
  it("parses a bare JSON object", () => {
    expect(extractJson('{"a": 1}')).toEqual({ a: 1 })
  })

  it("parses a bare JSON array", () => {
    expect(extractJson('[1, 2, 3]')).toEqual([1, 2, 3])
  })

  it("parses a JSON primitive", () => {
    expect(extractJson("123")).toBe(123)
    expect(extractJson('"hello"')).toBe("hello")
  })

  it("strips a fenced code block with json tag", () => {
    expect(extractJson('```json\n{"a": 1}\n```')).toEqual({ a: 1 })
  })

  it("strips a fenced code block without a tag", () => {
    expect(extractJson('```\n{"a": 1}\n```')).toEqual({ a: 1 })
  })

  it("strips a label prefix", () => {
    expect(extractJson("Here is the result: {\"a\": 1}")).toEqual({ a: 1 })
    expect(extractJson("json: {\"a\": 1}")).toEqual({ a: 1 })
    expect(extractJson("Data:\n{\"a\": 1}")).toEqual({ a: 1 })
  })

  it("extracts the first balanced object from wrapped prose", () => {
    const raw = 'The table is below.\n{"headers": ["A"], "rows": [["1"]]}\nHope this helps.'
    expect(extractJson(raw)).toEqual({ headers: ["A"], rows: [["1"]] })
  })

  it("extracts the first balanced array from wrapped prose", () => {
    expect(extractJson('values are: [1, 2, 3] then rest')).toEqual([1, 2, 3])
  })

  it("handles braces inside JSON strings", () => {
    expect(extractJson('{"a": "}", "b": "{"}')).toEqual({ a: "}", b: "{" })
  })

  it("parses an array of objects", () => {
    expect(extractJson('[{"a": 1}, {"b": 2}]')).toEqual([{ a: 1 }, { b: 2 }])
  })

  it("returns null for empty input", () => {
    expect(extractJson("")).toBeNull()
    expect(extractJson("   ")).toBeNull()
    expect(extractJson(undefined as unknown as string)).toBeNull()
  })

  it("returns null for non-JSON prose", () => {
    expect(extractJson("This is just some text without any structure.")).toBeNull()
  })

  it("returns null for unbalanced braces", () => {
    expect(extractJson('{"a": 1')).toBeNull()
  })

  it("returns null for invalid JSON inside fences", () => {
    expect(extractJson('```json\n{not json}\n```')).toBeNull()
  })
})

describe("parseStructuredOutput — table", () => {
  const ok = (raw: string) => parseStructuredOutput("table", raw)

  it("accepts a valid table", () => {
    const result = ok('{"headers": ["Name", "Score"], "rows": [[" A ", "90"]]}')
    expect(result).toEqual({
      ok: true,
      data: { headers: ["Name", "Score"], rows: [["A", "90"]] },
    })
  })

  it("accepts a table with headers and no rows", () => {
    const result = ok('{"headers": ["Name"], "rows": []}')
    expect(result.ok).toBe(true)
  })

  it("accepts a headerless table with uniform rows", () => {
    const result = ok('{"rows": [["a", "b"], ["c", "d"]]}')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data).toEqual({ headers: [], rows: [["a", "b"], ["c", "d"]] })
  })

  it("rejects non-JSON output", () => {
    expect(ok("not json").ok).toBe(false)
  })

  it("rejects non-object JSON", () => {
    expect(ok("[1, 2, 3]").ok).toBe(false)
  })

  it("rejects row width mismatch against headers", () => {
    const result = ok('{"headers": ["A", "B"], "rows": [["1"]]}')
    expect(result).toEqual({ ok: false, error: "row 1 has 1 columns but expected 2" })
  })

  it("rejects row width mismatch when headerless", () => {
    const result = ok('{"rows": [["a", "b"], ["c"]]}')
    expect(result).toEqual({ ok: false, error: "row 2 has 1 columns but expected 2" })
  })

  it("rejects an entirely empty table", () => {
    const result = ok('{"headers": [], "rows": []}')
    expect(result.ok).toBe(false)
  })

  it("rejects headers that are not strings", () => {
    expect(ok('{"headers": [1], "rows": []}').ok).toBe(false)
  })

  it("rejects rows that are not arrays of strings", () => {
    expect(ok('{"headers": ["A"], "rows": [[1]]}').ok).toBe(false)
    expect(ok('{"headers": ["A"], "rows": "nope"}').ok).toBe(false)
  })

  it("rejects too many columns", () => {
    const headers = Array.from({ length: 31 }, (_, i) => `h${i}`)
    const result = ok(JSON.stringify({ headers, rows: [] }))
    expect(result).toEqual({ ok: false, error: "'headers' has 31 columns; maximum is 30" })
  })

  it("rejects too many rows", () => {
    const rows = Array.from({ length: 201 }, () => ["a"])
    const result = ok(JSON.stringify({ headers: ["a"], rows }))
    expect(result).toEqual({ ok: false, error: "table has 201 rows; maximum is 200" })
  })

  it("rejects oversized cells", () => {
    const result = ok(JSON.stringify({ headers: ["h"], rows: [["x".repeat(501)]] }))
    expect(result).toEqual({ ok: false, error: "row 1 has a cell exceeding 500 characters" })
  })
})

describe("parseStructuredOutput — chart", () => {
  const ok = (raw: string) => parseStructuredOutput("chart", raw)

  it("accepts a valid chart", () => {
    const result = ok('{"title": "Sales", "labels": ["Jan", "Feb"], "datasets": [{"label": "2024", "data": [30, 45]}]}')
    expect(result).toEqual({
      ok: true,
      data: {
        title: "Sales",
        labels: ["Jan", "Feb"],
        datasets: [{ label: "2024", data: [30, 45] }],
      },
    })
  })

  it("defaults a missing title to an empty string", () => {
    const result = ok('{"labels": ["a"], "datasets": [{"label": "s", "data": [1]}]}')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data.title).toBe("")
  })

  it("trims labels", () => {
    const result = ok('{"title": "", "labels": [" Jan "], "datasets": [{"label": "s", "data": [1]}]}')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data.labels).toEqual(["Jan"])
  })

  it("trims the title", () => {
    const result = ok('{"title": "  Sales  ", "labels": ["a"], "datasets": [{"label": "s", "data": [1]}]}')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data.title).toBe("Sales")
  })

  it("trims dataset labels", () => {
    const result = ok('{"title": "", "labels": ["a"], "datasets": [{"label": "  2024  ", "data": [1]}]}')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data.datasets).toEqual([{ label: "2024", data: [1] }])
  })

  it("rejects non-JSON output", () => {
    expect(ok("nope").ok).toBe(false)
  })

  it("rejects dataset data length mismatch", () => {
    const result = ok('{"title": "", "labels": ["a", "b"], "datasets": [{"label": "s", "data": [1]}]}')
    expect(result).toEqual({ ok: false, error: 'dataset "s" has 1 data points but expected 2' })
  })

  it("rejects numeric values that are quoted strings", () => {
    const result = ok('{"title": "", "labels": ["a"], "datasets": [{"label": "s", "data": ["1"]}]}')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("must be an array of numbers")
  })

  it("rejects empty labels", () => {
    const result = ok('{"title": "", "labels": [], "datasets": [{"label": "s", "data": []}]}')
    expect(result.ok).toBe(false)
  })

  it("rejects empty datasets", () => {
    const result = ok('{"title": "", "labels": ["a"], "datasets": []}')
    expect(result.ok).toBe(false)
  })

  it("rejects too many labels", () => {
    const labels = Array.from({ length: 51 }, (_, i) => `l${i}`)
    const result = ok(JSON.stringify({ title: "", labels, datasets: [{ label: "s", data: labels.map(() => 1) }] }))
    expect(result).toEqual({ ok: false, error: "'labels' has 51 entries; maximum is 50" })
  })

  it("rejects too many datasets", () => {
    const datasets = Array.from({ length: 11 }, () => ({ label: "s", data: [1] }))
    const result = ok(JSON.stringify({ title: "", labels: ["a"], datasets }))
    expect(result).toEqual({ ok: false, error: "'datasets' has 11 entries; maximum is 10" })
  })

  it("rejects values beyond the magnitude cap", () => {
    const result = ok(JSON.stringify({ title: "", labels: ["a"], datasets: [{ label: "s", data: [1000000001] }] }))
    expect(result).toEqual({ ok: false, error: 'dataset "s" contains a value exceeding ±1000000000' })
  })

  it("rejects a non-string title", () => {
    const result = ok('{"title": 42, "labels": ["a"], "datasets": [{"label": "s", "data": [1]}]}')
    expect(result.ok).toBe(false)
  })

  it("rejects datasets that are not objects", () => {
    const result = ok('{"title": "", "labels": ["a"], "datasets": ["x"]}')
    expect(result.ok).toBe(false)
  })
})
