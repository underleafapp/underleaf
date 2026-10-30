import { describe, expect, it } from "vitest"
import type { Value } from "platejs"
import { MAX_CHECK_DIAGNOSTICS, checkDocument } from "./document-check"
import { plateToTypst } from "./typst/serialize-document"

const text = (value: string) => ({ text: value })
const p = (id: string, ...children: unknown[]) => ({ id, type: "p", children })
const ref = (target: string) => ({ type: "ref", target, children: [text("")] })
const cite = (keys: string[]) => ({ type: "cite", keys, children: [text("")] })
const equation = (id: string, tex: string) => ({ id, type: "equation", texExpression: tex, children: [text("")] })
const inlineEquation = (tex: string) => ({ type: "inline_equation", texExpression: tex, children: [text("")] })
const callout = (id: string) => ({ id, type: "callout", children: [p(`${id}-p`, text("Note"))] })
const bibliography = (id = "bib") => ({
  id, type: "bibliography", style: "ieee", children: [text("")],
  entries: [{ key: "smith2020", type: "article", title: "A study", authors: ["Smith, Jane"], year: 2020 }],
})

describe("checkDocument", () => {
  it("returns nothing for a sound academic document", () => {
    const content = [p("a", text("Hello "), cite(["smith2020"]), text(" "), inlineEquation("x^2")), equation("eq", "a = b"), bibliography()]
    expect(checkDocument(content, {})).toEqual([])
  })

  it("reports schema problems on the containing block", () => {
    const content = [p("a", text("fine")), { id: "bad", type: "not-a-node", children: [] }]
    const diagnostics = checkDocument(content, {})
    expect(diagnostics.length).toBeGreaterThan(0)
    expect(diagnostics[0]).toMatchObject({ code: "schema-invalid", severity: "error", path: ["bad"] })
  })

  it("reports schema problems without a block ID when the node has none", () => {
    expect(checkDocument("nope", {})).toEqual([expect.objectContaining({ code: "schema-invalid" })])
    expect(checkDocument("nope", {})[0]).not.toHaveProperty("path")
  })

  it("reports each reference code with the reference engine's message", () => {
    const content = [p("a", ref("missing"), ref("a"), cite(["nope"]))]
    const codes = checkDocument(content, {}).map((diagnostic) => diagnostic.code)
    expect(codes).toEqual(["reference-unresolved", "reference-unsupported-target", "citation-without-bibliography"])
  })

  it("reports display and inline equations that cannot convert, naming unsupported commands", () => {
    const content = [equation("bad", String.raw`\foobar{x} + 1`), p("inline", inlineEquation(String.raw`\bazqux y`)), equation("good", "y = 2")]
    expect(checkDocument(content, {})).toEqual([
      expect.objectContaining({ code: "equation-unconvertible", severity: "error", path: ["bad"], message: expect.stringContaining("\\foobar") }),
      expect.objectContaining({ code: "equation-unconvertible", severity: "error", path: ["inline"], message: expect.stringContaining("\\bazqux") }),
    ])
  })

  it("reports one diagnostic per block and message, not one per inline equation", () => {
    const bad = String.raw`\bazqux y`
    const content = [p("many", inlineEquation(bad), text(" "), inlineEquation(bad), text(" "), inlineEquation(String.raw`\other z`)), p("again", inlineEquation(bad))]
    const diagnostics = checkDocument(content, {})
    expect(diagnostics.map((diagnostic) => [diagnostic.path, diagnostic.message.includes("\\bazqux")])).toEqual([[["many"], true], [["many"], false], [["again"], true]])
    expect(plateToTypst(content as Value, {}).diagnostics.filter((diagnostic) => diagnostic.phase === "validation")).toHaveLength(3)
  })

  it("reports an equation nested in a container on the top-level block", () => {
    const content = [{ id: "box", type: "callout", children: [equation("inner", String.raw`\foobar{x}`)] }]
    const codes = checkDocument(content, {})
    expect(codes).toEqual([
      expect.objectContaining({ code: "equation-unconvertible", path: ["box"] }),
      expect.objectContaining({ code: "academic-avoid", path: ["box"] }),
    ])
  })

  it("reports avoided blocks as info", () => {
    expect(checkDocument([callout("c")], {})).toEqual([
      expect.objectContaining({ code: "academic-avoid", severity: "info", path: ["c"], message: expect.stringContaining("callout") }),
    ])
  })

  it("is deterministic and ordered: schema, references, equations, academic", () => {
    const content = [callout("c"), equation("bad", String.raw`\foobar{x}`), p("a", ref("missing"))]
    const first = checkDocument(content, {})
    expect(checkDocument(structuredClone(content), {})).toEqual(first)
    expect(first.map((diagnostic) => diagnostic.code)).toEqual(["reference-unresolved", "equation-unconvertible", "academic-avoid"])
  })

  it("caps the result", () => {
    const content = Array.from({ length: MAX_CHECK_DIAGNOSTICS + 50 }, (_, index) => callout(`c${index}`))
    expect(checkDocument(content, {})).toHaveLength(MAX_CHECK_DIAGNOSTICS)
  })

  it("caps the validation diagnostics a render reports too", () => {
    const content = Array.from({ length: 1200 }, (_, index) => callout(`c${index}`))
    expect(plateToTypst(content as Value, {}).diagnostics.filter((diagnostic) => diagnostic.phase === "validation")).toHaveLength(MAX_CHECK_DIAGNOSTICS)
  })

  it("checks a 1,000-block document in milliseconds", () => {
    const content = Array.from({ length: 1000 }, (_, index) => p(`p${index}`, text("Some prose "), inlineEquation("x^2 + y_i"), text(" and more.")))
    const started = performance.now()
    expect(checkDocument(content, {})).toEqual([])
    expect(performance.now() - started).toBeLessThan(2000)
  })
})

describe("check and render parity", () => {
  it("renders exactly the validation diagnostics the check returns", () => {
    const content = [
      p("refs", ref("missing"), cite(["nope"]), inlineEquation(String.raw`\bazqux y`)),
      equation("bad", String.raw`\foobar{x} + 1`),
      callout("c"),
      bibliography(),
    ]
    const checked = checkDocument(content, {})
    expect(checked.map((diagnostic) => diagnostic.code)).toEqual(expect.arrayContaining([
      "reference-unresolved", "citation-unknown-key", "equation-unconvertible", "academic-avoid", "bibliography-unused-entries",
    ]))
    const rendered = plateToTypst(content as Value, {}).diagnostics
      .filter((diagnostic) => diagnostic.phase === "validation")
      .map((diagnostic) => ({
        code: diagnostic.code,
        severity: diagnostic.severity,
        message: diagnostic.message,
        ...(diagnostic.blockId ? { path: [diagnostic.blockId] } : {}),
      }))
    expect(rendered).toEqual(checked)
  })
})
