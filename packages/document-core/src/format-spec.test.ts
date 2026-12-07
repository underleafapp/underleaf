import { describe, expect, it } from "vitest"
import { FORMAT_SPEC_SCHEMA, type FormatSpec } from "@underleaf/contracts/format-spec"
import { BUILTIN_FORMAT_SPECS, builtinFormatSpec } from "./format-spec-builtin"
import { evaluateFormatSpec, type MeasuredLayout } from "./format-spec"
import { PUBLISHING_TEMPLATES } from "./publishing-templates"

const para = (id: string, text: string) => ({ type: "p", id, children: [{ text }] })
const spec = (rules: Omit<FormatSpec, "id" | "name">): FormatSpec => FORMAT_SPEC_SCHEMA.parse({ id: "test", name: "Test", ...rules })
const check = (rules: Omit<FormatSpec, "id" | "name">, publishing: Record<string, unknown> = {}, content: unknown[] = [para("a", "Hello world")], measured?: MeasuredLayout) =>
  evaluateFormatSpec({ content, publishing }, spec(rules), measured ? { measured } : {})
const codes = (report: ReturnType<typeof check>) => report.diagnostics.map((item) => item.code)

describe("page rules", () => {
  it("checks paper size (default a4)", () => {
    expect(check({ page: { sizes: ["a4"] } }).clean).toBe(true)
    const report = check({ page: { sizes: ["a4"] } }, { paperSize: "legal" })
    expect(codes(report)).toEqual(["format-page-size"])
    expect(report.diagnostics[0]!.message).toContain("legal")
  })
  it("checks minimum and exact margins", () => {
    expect(check({ page: { margin: { minMm: 25 } } }).clean).toBe(true)
    expect(codes(check({ page: { margin: { minMm: 25 } } }, { margin: "compact" }))).toEqual(["format-page-margin"])
    expect(check({ page: { margin: { exactMm: 35 } } }, { margin: "wide" }).clean).toBe(true)
    expect(codes(check({ page: { margin: { exactMm: 35 } } }))).toEqual(["format-page-margin"])
  })
  it("checks columns", () => {
    expect(check({ page: { columns: 1 } }).clean).toBe(true)
    expect(codes(check({ page: { columns: 2 } }))).toEqual(["format-page-columns"])
  })
})

describe("type rules", () => {
  it("checks the body font id, with the default font when unset", () => {
    expect(check({ type: { fonts: ["lora"] } }, { style: { bodyFont: "lora" } }).clean).toBe(true)
    expect(codes(check({ type: { fonts: ["lora"] } }))).toEqual(["format-type-font"])
    expect(check({ type: { fonts: ["latin-modern-roman"] } }).clean).toBe(true)
  })
  it("checks the font size range (default 11)", () => {
    expect(check({ type: { fontSizePt: { min: 10, max: 12 } } }).clean).toBe(true)
    expect(codes(check({ type: { fontSizePt: { min: 10, max: 12 } } }, { fontSize: 9 }))).toEqual(["format-type-font-size"])
    expect(codes(check({ type: { fontSizePt: { max: 10 } } }))).toEqual(["format-type-font-size"])
  })
  it("checks line height (0.8 + lineSpacing)", () => {
    expect(check({ type: { lineHeight: { min: 1.4 } } }).clean).toBe(true)
    expect(codes(check({ type: { lineHeight: { min: 1.5 } } }))).toEqual(["format-type-line-height"])
    expect(check({ type: { lineHeight: { min: 1.5 } } }, { lineSpacing: 0.7 }).clean).toBe(true)
  })
})

describe("length rules", () => {
  const abstract = (words: number) => ({ frontMatter: { abstract: Array.from({ length: words }, () => "word").join(" ") } })
  it("checks abstract words", () => {
    expect(check({ length: { maxAbstractWords: 5 } }, abstract(5)).clean).toBe(true)
    const report = check({ length: { maxAbstractWords: 5 } }, abstract(6))
    expect(codes(report)).toEqual(["format-length-abstract"])
    expect(report.diagnostics[0]!.message).toContain("has 6")
  })
  it("checks body words, ignoring the bibliography", () => {
    const content = [para("a", "one two three"), { type: "bibliography", id: "b", entries: [], children: [{ text: "ignored words here" }] }]
    expect(check({ length: { maxWords: 3 } }, {}, content).clean).toBe(true)
    expect(codes(check({ length: { maxWords: 2 } }, {}, content))).toEqual(["format-length-words"])
  })
  it("checks the page count when measured and skips it otherwise", () => {
    expect(check({ length: { maxPages: 2 } }, {}, undefined, { pageCount: 2, diagnostics: [] }).clean).toBe(true)
    expect(codes(check({ length: { maxPages: 2 } }, {}, undefined, { pageCount: 3, diagnostics: [] }))).toEqual(["format-length-pages"])
    const skipped = check({ length: { maxPages: 2 } })
    expect(skipped.skipped).toEqual(["length.maxPages"])
    expect(skipped.complete).toBe(false)
    expect(skipped.diagnostics).toMatchObject([{ code: "format-rule-skipped", severity: "info" }])
  })
})

describe("structure rules", () => {
  it("requires front matter fields", () => {
    const rules = { structure: { frontMatter: ["title", "authors", "abstract", "keywords"] as ("title" | "authors" | "abstract" | "keywords")[] } }
    expect(check(rules, { frontMatter: { title: "T", authors: [{ name: "A" }], abstract: "x", keywords: ["k"] } }).clean).toBe(true)
    expect(codes(check(rules, { frontMatter: { title: "T" } }))).toEqual(["format-structure-front-matter", "format-structure-front-matter", "format-structure-front-matter"])
  })
  it("requires headings case-insensitively and ignoring numbers", () => {
    const content = [{ type: "h1", id: "h", children: [{ text: "2 INTRODUCTION" }] }]
    expect(check({ structure: { headings: ["introduction"] } }, {}, content).clean).toBe(true)
    expect(codes(check({ structure: { headings: ["Methods"] } }, {}, content))).toEqual(["format-structure-heading"])
  })
  it("requires or forbids a bibliography and checks its style", () => {
    const bibliography = { type: "bibliography", id: "bib", entries: [], style: "apa", children: [{ text: "" }] }
    expect(codes(check({ structure: { bibliography: true } }))).toEqual(["format-structure-bibliography"])
    expect(check({ structure: { bibliography: true } }, {}, [bibliography]).clean).toBe(true)
    expect(codes(check({ structure: { bibliography: false } }, {}, [bibliography]))).toEqual(["format-structure-bibliography"])
    expect(check({ structure: { citationStyle: "apa" } }, {}, [bibliography]).clean).toBe(true)
    const wrong = check({ structure: { citationStyle: "ieee" } }, {}, [bibliography])
    expect(codes(wrong)).toEqual(["format-structure-citation-style"])
    expect(wrong.diagnostics[0]!.path).toEqual(["bib"])
    expect(codes(check({ structure: { citationStyle: "ieee" } }))).toEqual(["format-structure-citation-style"])
  })
})

describe("integrity rules", () => {
  it("reports unresolved references with the existing codes and block id", () => {
    const content = [{ type: "p", id: "p1", children: [{ text: "see " }, { type: "ref", target: "missing", children: [{ text: "" }] }] }]
    const report = check({ integrity: { noUnresolvedReferences: true } }, {}, content)
    expect(report.diagnostics).toMatchObject([{ code: "reference-unresolved", severity: "error", path: ["p1"] }])
    expect(check({ integrity: { noUnresolvedReferences: true } }).clean).toBe(true)
  })
  it("requires captions on figures and tables", () => {
    const content = [
      { type: "img", id: "f1", url: "x.png", children: [{ text: "" }] },
      { type: "img", id: "f2", url: "x.png", caption: [{ text: "Fine" }], children: [{ text: "" }] },
      { type: "table", id: "t1", children: [] },
    ]
    const report = check({ integrity: { captions: true } }, {}, content)
    expect(report.diagnostics.map((item) => [item.code, item.path])).toEqual([["format-caption-missing", ["f1"]], ["format-caption-missing", ["t1"]]])
    expect(check({ integrity: { captions: true } }, {}, [content[1]]).clean).toBe(true)
  })
  it("reports layout overflow when measured and skips it otherwise", () => {
    const overflow = { code: "layout-overflow-table", severity: "warning" as const, message: "wide", path: ["t1"] }
    const report = check({ integrity: { noLayoutOverflow: true } }, {}, undefined, { pageCount: 1, diagnostics: [overflow] })
    expect(report.diagnostics).toMatchObject([{ code: "layout-overflow-table", severity: "error", path: ["t1"] }])
    expect(check({ integrity: { noLayoutOverflow: true } }, {}, undefined, { pageCount: 1, diagnostics: [] }).clean).toBe(true)
    expect(check({ integrity: { noLayoutOverflow: true } }).skipped).toEqual(["integrity.noLayoutOverflow"])
  })
})

describe("a spec with no rules and a mixed violation", () => {
  it("passes an empty spec", () => {
    expect(check({})).toMatchObject({ clean: true, complete: true, diagnostics: [] })
  })
  it("reports three distinct diagnostics, then passes once they are fixed", () => {
    const rules = { page: { margin: { minMm: 25 } }, length: { maxAbstractWords: 3 }, integrity: { noUnresolvedReferences: true } }
    const broken = [{ type: "p", id: "p1", children: [{ type: "ref", target: "nope", children: [{ text: "" }] }] }]
    const bad = check(rules, { margin: "compact", frontMatter: { abstract: "one two three four" } }, broken)
    expect(codes(bad)).toEqual(["format-page-margin", "format-length-abstract", "reference-unresolved"])
    const fixed = check(rules, { margin: "normal", frontMatter: { abstract: "one two three" } }, [para("p1", "ok")])
    expect(fixed).toMatchObject({ clean: true, diagnostics: [] })
  })
})

describe("built-in specs", () => {
  it("are valid, generic and one per page template", () => {
    expect(BUILTIN_FORMAT_SPECS.map((item) => item.id)).toEqual(["generic-article", "generic-conference-two-column", "generic-thesis"])
    for (const item of BUILTIN_FORMAT_SPECS) {
      expect(FORMAT_SPEC_SCHEMA.safeParse(item).success).toBe(true)
      expect(item.source).toBeUndefined()
    }
    expect(builtinFormatSpec("nope")).toBeUndefined()
  })
  it.each([["article", "generic-article"], ["conference", "generic-conference-two-column"], ["thesis", "generic-thesis"]])("the %s template satisfies %s on its layout rules", (templateId, specId) => {
    const template = PUBLISHING_TEMPLATES.find((item) => item.id === templateId)!
    const frontMatter = { title: "T", authors: [{ name: "A" }], abstract: "A short abstract.", keywords: ["k"] }
    const report = evaluateFormatSpec(
      { content: [para("a", "text"), { type: "bibliography", id: "b", entries: [], children: [{ text: "" }] }], publishing: { ...template.publishing, frontMatter } },
      builtinFormatSpec(specId)!,
      { measured: { pageCount: 1, diagnostics: [] } },
    )
    expect(report.diagnostics).toEqual([])
  })
})
