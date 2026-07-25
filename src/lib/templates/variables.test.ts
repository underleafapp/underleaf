import { describe, it, expect } from "vitest"
import { resolveVariables, buildVariableContext, resolveBlockData, buildUserVariableMap } from "./variables"

function makeBlock(type: string, data: Record<string, unknown>) {
  return { id: "test-id", type, data }
}

const context = buildVariableContext(
  [
    makeBlock("cover", {
      title: "My Paper",
      author: "Alice",
      subject: "Physics",
      date: "2026-01-15",
      college: "MIT",
      registrationNumber: "42",
    }),
  ],
  [{ key: "companyName", value: "Acme Corp" }],
)

describe("buildUserVariableMap", () => {
  it("builds a map from definitions", () => {
    const m = buildUserVariableMap([{ key: "a", value: "1" }, { key: "b", value: "2" }])
    expect(m.get("a")).toBe("1")
    expect(m.get("b")).toBe("2")
  })

  it("skips empty keys", () => {
    const m = buildUserVariableMap([{ key: "", value: "x" }])
    expect(m.has("")).toBe(false)
  })

  it("trims keys", () => {
    const m = buildUserVariableMap([{ key: "  foo  ", value: "bar" }])
    expect(m.get("foo")).toBe("bar")
  })
})

describe("buildVariableContext", () => {
  it("extracts cover fields", () => {
    expect(context.cover?.title).toBe("My Paper")
    expect(context.cover?.author).toBe("Alice")
    expect(context.cover?.college).toBe("MIT")
  })

  it("sets cover to null when no cover block", () => {
    const ctx = buildVariableContext([makeBlock("section", { heading: "Intro" })], [])
    expect(ctx.cover).toBeNull()
  })

  it("builds user variable map", () => {
    expect(context.userVariables.get("companyName")).toBe("Acme Corp")
  })

  it("sets built-in date values", () => {
    expect(context.builtIn.currentYear).toBe(String(new Date().getFullYear()))
    expect(typeof context.builtIn.currentDate).toBe("string")
    expect(context.builtIn.currentDate.length).toBeGreaterThan(0)
  })
})

describe("resolveVariables", () => {
  it("resolves cover field variables", () => {
    expect(resolveVariables("Hello {{author}}", context)).toBe("Hello Alice")
    expect(resolveVariables("{{title}}", context)).toBe("My Paper")
    expect(resolveVariables("{{college}}", context)).toBe("MIT")
    expect(resolveVariables("{{registrationNumber}}", context)).toBe("42")
  })

  it("resolves user-defined variables", () => {
    expect(resolveVariables("{{companyName}}", context)).toBe("Acme Corp")
  })

  it("resolves built-in date variables", () => {
    const year = String(new Date().getFullYear())
    expect(resolveVariables("Year: {{currentYear}}", context)).toBe("Year: " + year)
    expect(resolveVariables("{{currentMonth}}", context)).toBe(new Date().toLocaleString("en-US", { month: "long" }))
    expect(resolveVariables("{{currentDay}}", context)).toBe(String(new Date().getDate()))
  })

  it("resolves custom date format", () => {
    const now = new Date()
    const y = String(now.getFullYear())
    const m = String(now.getMonth() + 1).padStart(2, "0")
    const d = String(now.getDate()).padStart(2, "0")
    expect(resolveVariables("{{currentDate:YYYY-MM-DD}}", context)).toBe(y + "-" + m + "-" + d)
  })

  it("leaves unknown variables as-is", () => {
    expect(resolveVariables("{{unknownVar}}", context)).toBe("{{unknownVar}}")
    expect(resolveVariables("{{unknown}}", context)).toBe("{{unknown}}")
  })

  it("resolves multiple variables in one string", () => {
    expect(resolveVariables("{{author}} at {{college}}", context)).toBe("Alice at MIT")
  })

  it("returns empty string for missing cover field", () => {
    const ctx = buildVariableContext([makeBlock("cover", { title: "Only" })], [])
    expect(resolveVariables("{{author}}", ctx)).toBe("")
  })

  it("leaves cover field as-is when no cover block exists", () => {
    const ctx = buildVariableContext([], [])
    expect(resolveVariables("{{author}}", ctx)).toBe("{{author}}")
  })

  it("resolves cover field on the cover block itself", () => {
    const ctx = buildVariableContext(
      [makeBlock("cover", { title: "Doc", author: "Bob", date: "2026", college: "Harvard", subject: "CS", registrationNumber: "1" })],
      [],
    )
    expect(resolveVariables("{{title}} by {{author}}", ctx)).toBe("Doc by Bob")
  })
})

describe("resolveBlockData", () => {
  const ctx = buildVariableContext(
    [makeBlock("cover", { title: "Doc", author: "Bob", date: "2026", college: "Harvard", subject: "CS", registrationNumber: "1" })],
    [{ key: "course", value: "CS101" }],
  )

  it("resolves string fields", () => {
    const result = resolveBlockData({ content: "Welcome to {{course}}" }, ctx)
    expect(result.content).toBe("Welcome to CS101")
  })

  it("resolves strings in arrays", () => {
    const result = resolveBlockData({ items: ["{{course}}", "{{author}}"] }, ctx)
    expect(result.items).toEqual(["CS101", "Bob"])
  })

  it("resolves strings in nested objects", () => {
    const result = resolveBlockData({
      lines: [
        { label: "Course", value: "{{course}}" },
        { label: "Name", value: "{{author}}" },
      ],
    }, ctx)
    expect(result.lines).toEqual([
      { label: "Course", value: "CS101" },
      { label: "Name", value: "Bob" },
    ])
  })

  it("resolves strings in nested arrays (table rows)", () => {
    const result = resolveBlockData({
      headers: ["Name", "Value"],
      rows: [["{{author}}", "{{course}}"]],
    }, ctx)
    expect(result.rows).toEqual([["Bob", "CS101"]])
  })

  it("resolves strings in dataset labels", () => {
    const result = resolveBlockData({
      datasets: [{ label: "{{course}} Revenue", data: [1, 2] }],
    }, ctx)
    expect(result.datasets).toEqual([{ label: "CS101 Revenue", data: [1, 2] }])
  })

  it("does not modify non-string values", () => {
    const result = resolveBlockData({ number: 42, bool: true, nullVal: null }, ctx)
    expect(result.number).toBe(42)
    expect(result.bool).toBe(true)
    expect(result.nullVal).toBeNull()
  })

  it("resolves all string fields in a block", () => {
    const result = resolveBlockData({
      heading: "Report for {{course}}",
      content: "Authored by {{author}}",
    }, ctx)
    expect(result.heading).toBe("Report for CS101")
    expect(result.content).toBe("Authored by Bob")
  })
})
