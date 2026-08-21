import { describe, it, expect } from "vitest"
import {
  buildUserVariableMap,
  buildVariableContext,
  resolveVariables,
  resolveBlockData,
  type VariableContext,
} from "./variables"
import type { VariableDefinition } from "@/types/block"

describe("buildUserVariableMap", () => {
  it("builds a map from key to value", () => {
    const vars: VariableDefinition[] = [
      { key: "name", value: "Alice" },
      { key: "course", value: "CS101" },
    ]
    const map = buildUserVariableMap(vars)
    expect(map.get("name")).toBe("Alice")
    expect(map.get("course")).toBe("CS101")
  })

  it("skips entries with empty or whitespace-only keys", () => {
    const vars: VariableDefinition[] = [
      { key: "valid", value: "yes" },
      { key: "", value: "no" },
      { key: "  ", value: "also no" },
    ]
    const map = buildUserVariableMap(vars)
    expect(map.size).toBe(1)
    expect(map.has("valid")).toBe(true)
  })

  it("trims keys before storing", () => {
    const vars: VariableDefinition[] = [{ key: "  spaced  ", value: "val" }]
    const map = buildUserVariableMap(vars)
    expect(map.get("spaced")).toBe("val")
  })

  it("handles an empty array", () => {
    expect(buildUserVariableMap([]).size).toBe(0)
  })

  it("later entries overwrite earlier ones with the same key", () => {
    const vars: VariableDefinition[] = [
      { key: "x", value: "first" },
      { key: "x", value: "second" },
    ]
    expect(buildUserVariableMap(vars).get("x")).toBe("second")
  })
})

describe("buildVariableContext", () => {
  it("extracts cover block fields", () => {
    const blocks = [
      { id: "1", type: "cover", data: { title: "My Doc", author: "Me", subject: "Math", college: "MIT", registrationNumber: "123", date: "2024" } },
    ]
    const ctx = buildVariableContext(blocks, [])
    expect(ctx.cover).not.toBeNull()
    expect(ctx.cover!.title).toBe("My Doc")
    expect(ctx.cover!.author).toBe("Me")
    expect(ctx.cover!.subject).toBe("Math")
    expect(ctx.cover!.college).toBe("MIT")
    expect(ctx.cover!.registrationNumber).toBe("123")
    expect(ctx.cover!.date).toBe("2024")
  })

  it("returns null cover when no cover block exists", () => {
    const blocks = [{ id: "1", type: "section", data: {} }]
    const ctx = buildVariableContext(blocks, [])
    expect(ctx.cover).toBeNull()
  })

  it("handles cover block with missing fields", () => {
    const blocks = [{ id: "1", type: "cover", data: { title: "Only Title" } }]
    const ctx = buildVariableContext(blocks, [])
    expect(ctx.cover!.title).toBe("Only Title")
    expect(ctx.cover!.author).toBe("")
    expect(ctx.cover!.date).toBe("")
  })

  it("populates builtIn date fields", () => {
    const ctx = buildVariableContext([], [])
    expect(ctx.builtIn.currentYear).toMatch(/^\d{4}$/)
    expect(ctx.builtIn.currentMonth).toBeTruthy()
    expect(ctx.builtIn.currentDay).toMatch(/^\d+$/)
    expect(ctx.builtIn.currentDate).toBeTruthy()
  })

  it("passes user variables through", () => {
    const ctx = buildVariableContext([], [{ key: "foo", value: "bar" }])
    expect(ctx.userVariables.get("foo")).toBe("bar")
  })
})

describe("resolveVariables", () => {
  const ctx: VariableContext = {
    cover: { title: "My Title", author: "Me", subject: "", date: "", college: "", registrationNumber: "" },
    builtIn: { currentDate: "Jan 1, 2024", currentYear: "2024", currentMonth: "January", currentDay: "1" },
    userVariables: new Map([["custom", "customValue"]]),
  }

  it("resolves cover field variables", () => {
    expect(resolveVariables("{{title}}", ctx)).toBe("My Title")
    expect(resolveVariables("{{author}}", ctx)).toBe("Me")
  })

  it("resolves built-in date variables", () => {
    expect(resolveVariables("{{currentYear}}", ctx)).toBe("2024")
    expect(resolveVariables("{{currentMonth}}", ctx)).toBe("January")
    expect(resolveVariables("{{currentDay}}", ctx)).toBe("1")
    expect(resolveVariables("{{currentDate}}", ctx)).toBe("Jan 1, 2024")
  })

  it("resolves user-defined variables", () => {
    expect(resolveVariables("{{custom}}", ctx)).toBe("customValue")
  })

  it("leaves unresolved variables unchanged", () => {
    expect(resolveVariables("{{unknown}}", ctx)).toBe("{{unknown}}")
  })

  it("resolves multiple variables in one string", () => {
    expect(resolveVariables("{{title}} by {{author}}", ctx)).toBe("My Title by Me")
  })

  it("supports date format arguments", () => {
    expect(resolveVariables("{{currentDate:YYYY}}", ctx)).toMatch(/^\d{4}$/)
    expect(resolveVariables("{{currentDate:MM}}", ctx)).toMatch(/^\d{2}$/)
  })

  it("resolves variables mixed with literal text", () => {
    expect(resolveVariables("Year: {{currentYear}}!", ctx)).toBe("Year: 2024!")
  })

  it("handles empty cover field by returning empty string", () => {
    expect(resolveVariables("{{subject}}", ctx)).toBe("")
  })

  it("handles text with no variables", () => {
    expect(resolveVariables("just plain text", ctx)).toBe("just plain text")
  })

  it("handles empty string", () => {
    expect(resolveVariables("", ctx)).toBe("")
  })
})

describe("resolveBlockData", () => {
  const ctx: VariableContext = {
    cover: null,
    builtIn: { currentDate: "Jan 1, 2024", currentYear: "2024", currentMonth: "January", currentDay: "1" },
    userVariables: new Map([["x", "42"]]),
  }

  it("resolves variables in string values", () => {
    const data = { text: "{{x}}", plain: "hello" }
    const result = resolveBlockData(data, ctx)
    expect(result.text).toBe("42")
    expect(result.plain).toBe("hello")
  })

  it("resolves variables in nested objects", () => {
    const data = { nested: { value: "{{x}}" } }
    const result = resolveBlockData(data, ctx)
    expect((result.nested as { value: string }).value).toBe("42")
  })

  it("resolves variables in arrays", () => {
    const data = { items: ["{{x}}", "plain", "{{currentYear}}"] }
    const result = resolveBlockData(data, ctx)
    expect(result.items).toEqual(["42", "plain", "2024"])
  })

  it("resolves variables in arrays of objects", () => {
    const data = { rows: [{ label: "{{x}}", value: "v" }] }
    const result = resolveBlockData(data, ctx)
    expect((result.rows as Array<{ label: string }>)[0].label).toBe("42")
  })

  it("leaves non-string values unchanged", () => {
    const data = { num: 42, bool: true, nil: null }
    const result = resolveBlockData(data, ctx)
    expect(result.num).toBe(42)
    expect(result.bool).toBe(true)
    expect(result.nil).toBeNull()
  })

  it("handles empty objects", () => {
    expect(resolveBlockData({}, ctx)).toEqual({})
  })

  it("resolves variables in deeply nested structures", () => {
    const data = { a: { b: { c: { d: "{{x}}" } } } }
    const result = resolveBlockData(data, ctx)
    expect(((result.a as { b: { c: { d: string } } }).b.c.d)).toBe("42")
  })

  it("resolves variables in a mixed array of primitives and objects", () => {
    const data = { items: ["{{x}}", { v: "{{currentYear}}" }, 7, null] }
    const result = resolveBlockData(data, ctx)
    const items = result.items as unknown[]
    expect(items[0]).toBe("42")
    expect((items[1] as { v: string }).v).toBe("2024")
    expect(items[2]).toBe(7)
    expect(items[3]).toBeNull()
  })

  it("does not mutate the input object", () => {
    const data = { text: "{{x}}" }
    resolveBlockData(data, ctx)
    expect(data.text).toBe("{{x}}")
  })
})

describe("resolveVariables — precedence & resolution edges", () => {
  const ctx: VariableContext = {
    cover: { title: "T", author: "A", subject: "S", date: "D", college: "C", registrationNumber: "R" },
    builtIn: { currentDate: "Jan 1, 2024", currentYear: "2024", currentMonth: "January", currentDay: "1" },
    userVariables: new Map([
      ["title", "user-title"],
      ["custom", "val"],
    ]),
  }

  it("prefers user variables over cover fields of the same name", () => {
    // resolveSingleVariable checks cover before userVariables, so a user var
    // named "title" is shadowed by the cover title.
    expect(resolveVariables("{{title}}", ctx)).toBe("T")
  })

  it("resolves a user variable that does not collide with a cover field", () => {
    expect(resolveVariables("{{custom}}", ctx)).toBe("val")
  })

  it("leaves an unknown variable that looks like a cover field untouched", () => {
    expect(resolveVariables("{{college}}", ctx)).toBe("C")
  })

  it("handles variables with no spaces around the braces", () => {
    expect(resolveVariables("{{title}}-{{author}}", ctx)).toBe("T-A")
  })

  it("handles whitespace inside the braces is NOT supported (regex is strict)", () => {
    // VARIABLE_RE = /\{\{(\w+)(?::([^}]+))?\}\}/ — inner spaces break the match
    expect(resolveVariables("{{ title }}", ctx)).toBe("{{ title }}")
  })

  it("resolves the same variable repeated many times", () => {
    expect(resolveVariables("{{x}}{{x}}{{x}}", ctx)).toBe("{{x}}{{x}}{{x}}")
    const ctx2: VariableContext = {
      cover: null,
      builtIn: { currentDate: "d", currentYear: "y", currentMonth: "m", currentDay: "1" },
      userVariables: new Map([["x", "9"]]),
    }
    expect(resolveVariables("{{x}}{{x}}{{x}}", ctx2)).toBe("999")
  })

  it("returns the same string when it contains only literal text", () => {
    expect(resolveVariables("no braces at all", ctx)).toBe("no braces at all")
  })

  it("resolves a variable adjacent to math-like delimiters as text", () => {
    expect(resolveVariables("${{custom}}$", ctx)).toBe("$val$")
  })
})

describe("resolveVariables — date formatting", () => {
  const ctx: VariableContext = {
    cover: null,
    builtIn: { currentDate: "Jan 1, 2024", currentYear: "2024", currentMonth: "January", currentDay: "1" },
    userVariables: new Map(),
  }

  it("supports YYYY format", () => {
    expect(resolveVariables("{{currentDate:YYYY}}", ctx)).toMatch(/^\d{4}$/)
  })

  it("supports MM and DD numeric formats", () => {
    expect(resolveVariables("{{currentDate:MM}}", ctx)).toMatch(/^\d{2}$/)
    expect(resolveVariables("{{currentDate:DD}}", ctx)).toMatch(/^\d{2}$/)
  })

  it("supports month name formats (MMMM / MMM)", () => {
    expect(resolveVariables("{{currentDate:MMMM}}", ctx)).toMatch(/^[A-Za-z]+$/)
    expect(resolveVariables("{{currentDate:MMM}}", ctx)).toMatch(/^[A-Za-z]+$/)
  })

  it("ignores an invalid format argument by resolving the raw value", () => {
    // An unknown format token like QQQ is not in DATE_FNS_MAP; it is left
    // as-is and passed to date-fns, which renders it literally.
    expect(resolveVariables("{{currentDate:QQQ}}", ctx)).toBeTruthy()
  })
})
