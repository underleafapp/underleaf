import { describe, it, expect, afterAll } from "vitest"
import { inflateSync } from "node:zlib"
import { renderTemplate, type PdfOptions } from "@/lib/templates/render"
import { diagnoseCompilationErrors } from "@/lib/compile-diagnostics"
import { compileWithRealTypst, stopWasmServer, TINY_PNG, pdfHasMagic } from "@/test/typst-wasm-server"
import type { Block } from "@/types/block"

afterAll(() => {
  stopWasmServer()
})

const LONG_TIMEOUT = { timeout: 120_000 }

function render(blocks: unknown[], opts?: Partial<PdfOptions>, title = "Golden Doc") {
  return renderTemplate(title, blocks as Block[], opts)
}

// Counts text-showing operators across all decompressed PDF streams, proving
// whether svg text labels were actually drawn into the output.
function countTextOperators(pdf: Uint8Array): number {
  const decoder = new TextDecoder()
  let content = ""
  for (let i = 0; i < pdf.length - 1; i++) {
    if (pdf[i] === 0x78 && (pdf[i + 1] === 0x01 || pdf[i + 1] === 0x9c || pdf[i + 1] === 0xda)) {
      try {
        content += decoder.decode(inflateSync(pdf.slice(i)))
      } catch {
        // Not a zlib stream after all; keep scanning.
      }
    }
  }
  return (content.match(/Tj\b|TJ\b/g) ?? []).length
}

async function expectCompiles(blocks: unknown[], opts?: Partial<PdfOptions>, images?: Array<{ path: string; data: Uint8Array }>) {
  const { source, sourceMap } = render(blocks, opts)
  const outcome = await compileWithRealTypst(source, images)
  expect(outcome.hasError, JSON.stringify(outcome.diagnostics)).toBe(false)
  expect(pdfHasMagic(outcome.pdf)).toBe(true)
  return { source, sourceMap, outcome }
}

describe("real WASM golden compilation", LONG_TIMEOUT, () => {
  it("compiles a kitchen-sink document", async () => {
    const blocks = [
      { id: "b-cover", type: "cover", data: { title: "My Paper", author: "Alice", subject: "Physics", date: "2026", college: "MIT", registrationNumber: "42", lines: [{ label: "Course", value: "CS101" }], variant: "centered" } },
      { id: "b-sec", type: "section", data: { heading: "Intro", content: "Hello **world** with *emphasis*, a [link](https://example.com), inline math $x^2 + 1$, and a list:\n\n- item one\n- item two\n\n1. ordered one\n2. ordered two" } },
      { id: "b-table", type: "table", data: { headers: ["A", "B"], rows: [["1", "2"], ["3", "4"]], caption: "Results" } },
      { id: "b-math", type: "math", data: { equation: "\\int_0^1 x \\, dx = \\frac{1}{2}", isBlock: true, caption: "Integral" } },
      { id: "b-chart", type: "barchart", data: { title: "Chart", labels: ["A", "B", "C"], datasets: [{ label: "S1", data: [1, 2, 3] }, { label: "S2", data: [4, 5, 6] }], showValues: true } },
      { id: "b-code", type: "code", data: { language: "ts", code: "let x: number = 1;\nconsole.log(x);" } },
      { id: "b-callout", type: "callout", data: { variant: "warning", content: "Watch out" } },
      { id: "b-list", type: "list", data: { ordered: false, items: ["one", "two"] } },
      { id: "b-foot", type: "footnote", data: { content: "A footnote" } },
      { id: "b-toc", type: "toc", data: { title: "Contents" } },
      { id: "b-appendix", type: "appendix", data: { title: "Extra", content: "More info" } },
    ]
    const { outcome } = await expectCompiles(blocks, { accentColor: "#ff0000" })
    expect(outcome.pdf!.byteLength).toBeGreaterThan(5000)
  })

  it("compiles cover variants", async () => {
    for (const variant of ["academic", "minimal"] as const) {
      await expectCompiles([
        { id: "c", type: "cover", data: { title: "Thesis", author: "Bob", subject: "CS", date: "2026", college: "Harvard", variant } },
      ])
    }
  })

  it("compiles code variants and code containing backtick runs", async () => {
    for (const [code, language, variant] of [
      ["echo hi", "bash", "terminal"],
      ["x = 1", "py", "minimal"],
    ] as const) {
      await expectCompiles([{ id: "c", type: "code", data: { language, code, variant, caption: "" } }])
    }
    await expectCompiles([{ id: "c", type: "code", data: { language: "md", code: "```\ninner ticks\n```\nmore" } }])
    await expectCompiles([{ id: "c", type: "code", data: { language: "md", code: "````\nfour ticks\n````" } }])
    await expectCompiles([{ id: "c", type: "code", data: { language: "md", code: "`single` and ``double``" } }])
  })

  it("compiles hr variants together", async () => {
    const blocks = ["line", "dashed", "dotted", "thick", "spacer"].map((variant, i) => ({
      id: `hr${i}`, type: "hr", data: { variant },
    }))
    await expectCompiles(blocks)
  })

  it("compiles problem variants", async () => {
    for (const variant of ["standard", "compact", "boxed"] as const) {
      await expectCompiles([{ id: "p", type: "problem", data: { number: 1, question: "Q?", solution: "A.", variant } }])
    }
  })

  it("compiles callout variants", async () => {
    for (const variant of ["info", "warning", "danger"] as const) {
      await expectCompiles([{ id: "c", type: "callout", data: { variant, content: "**Note**: important" } }])
    }
  })

  it("compiles table variants", async () => {
    await expectCompiles([{ id: "t", type: "table", data: { headers: ["A", "B"], rows: [["1", "2"]], variant: "minimal", caption: "Minimal" } }])
    await expectCompiles([{ id: "t", type: "table", data: { headers: ["A"], rows: [["1"]], showHeader: false, caption: "" } }])
  })

  it("compiles decorative section with accent, columns and background", async () => {
    await expectCompiles([
      { id: "s", type: "section", data: { heading: "Decorated", content: "Content here", variant: "decorative", level: 2, columns: 2, backgroundColor: "#f3f4f6", accentColor: "#123456" } },
    ])
  })

  it("compiles images with border, radius, caption and natural sizing", async () => {
    const image = { path: "/images/img1.png", data: TINY_PNG }
    await expectCompiles(
      [{ id: "i", type: "image", data: { _imageId: "img1", _ext: "png", caption: "Figure caption", width: "100%", borderRadius: 5, borderColor: "#ff0000", borderWidth: 2, naturalWidth: 100, naturalHeight: 300 } }],
      undefined,
      [image],
    )
    await expectCompiles(
      [{ id: "i", type: "image", data: { _imageId: "img1", _ext: "png", caption: "", width: "100%", naturalWidth: 300, naturalHeight: 100 } }],
      undefined,
      [image],
    )
  })

  it("compiles a mermaid block with an embedded svg", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><style>.nodeLabel{font-family:'trebuchet ms',verdana,arial;}</style><rect x="10" y="10" width="40" height="20" rx="4" fill="#f3f4f6" stroke="#374151"/><text x="30" y="24" text-anchor="middle" font-size="10" fill="#111827">Start</text><line x1="50" y1="20" x2="90" y2="20" stroke="#374151" stroke-width="1.5"/><polygon points="90,15 100,20 90,25" fill="#374151"/><rect x="100" y="10" width="60" height="20" rx="4" fill="#ffffff" stroke="#374151"/><text x="130" y="24" text-anchor="middle" font-size="10" fill="#111827">End</text></svg>`
    const image = { path: "/images/mermaid1.svg", data: new TextEncoder().encode(svg) }
    const { outcome } = await expectCompiles(
      [{ id: "m", type: "mermaid", data: { _imageId: "mermaid1", caption: "A flow", width: "100%", naturalWidth: 200, naturalHeight: 100 } }],
      { pageNumbers: false },
      [image],
    )
    // Mermaid's htmlLabels: false output uses <text>; those labels must
    // actually be drawn into the pdf (this is what was missing before).
    expect(countTextOperators(outcome.pdf!)).toBeGreaterThan(0)
  })

  it("drops foreign-object labels, which is why they are rasterized before embedding", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#fff"/><foreignObject><div>label</div></foreignObject></svg>`
    const image = { path: "/images/mermaid1.svg", data: new TextEncoder().encode(svg) }
    const { outcome } = await expectCompiles(
      [{ id: "m", type: "mermaid", data: { _imageId: "mermaid1", caption: "", width: "100%", naturalWidth: 200, naturalHeight: 100 } }],
      { pageNumbers: false },
      [image],
    )
    expect(countTextOperators(outcome.pdf!)).toBe(0)
  })

  it("skips mermaid blocks without an embedded image", async () => {
    const { source } = render([{ id: "m", type: "mermaid", data: { source: "flowchart LR\nA-->B", caption: "" } }])
    expect(source).not.toContain("image(")
    const outcome = await compileWithRealTypst(source)
    expect(outcome.hasError).toBe(false)
  })

  it("compiles content with special characters", async () => {
    await expectCompiles([
      { id: "s", type: "section", data: { heading: "H#ed with [brackets] and $dollar$", content: "Text with #, $, [, ], @, <, >, *, _, \\ and _em_ and **bold**" } },
      { id: "t", type: "table", data: { headers: ["A#1", "B$"], rows: [["x_y", "[z]"], ["a\\b", "c<d>"]], caption: "T@ble [caption]" } },
    ])
  })

  it("compiles markdown tables inside section content", async () => {
    await expectCompiles([
      { id: "s", type: "section", data: { heading: "Data", content: "| A | B |\n|---|---|\n| 1 | 2 |\n\nAfter table" } },
    ])
  })

  it("compiles nested lists in section content", async () => {
    await expectCompiles([
      { id: "s", type: "section", data: { heading: "Lists", content: "- parent\n  - child one\n  - child two\n- other\n\n1. first\n   1. nested\n\n- **bold** parent\n  - *italic* child\n\n- a\n  - b\n    - c" } },
    ])
  })

  it("compiles loose, code and quote blocks inside list items", async () => {
    await expectCompiles([
      { id: "s", type: "section", data: { heading: "Lists", content: "- para one\n\n  para two\n- item\n  ```ts\n  const x = 1\n  ```\n- quoted\n  > block quote\n- after" } },
    ])
  })

  it("compiles list blocks with nested markdown items", async () => {
    await expectCompiles([
      { id: "l", type: "list", data: { ordered: false, items: ["- Nested root\n  - Nested child", "Plain item", "- Empty root\n    - Deep child"] } },
      { id: "l2", type: "list", data: { ordered: true, items: ["+ First\n  + Nested"], start: 3 } },
    ])
  })

  it("compiles nested lists in section content", async () => {
    await expectCompiles([
      { id: "s", type: "section", data: { heading: "Lists", content: "- parent\n  - child one\n  - child two\n- other\n\n1. first\n   1. nested\n\n- **bold** parent\n  - *italic* child\n\n- a\n  - b\n    - c" } },
    ])
  })

  it("compiles loose, code and quote blocks inside list items", async () => {
    await expectCompiles([
      { id: "s", type: "section", data: { heading: "Lists", content: "- para one\n\n  para two\n- item\n  ```ts\n  const x = 1\n  ```\n- quoted\n  > block quote\n- after" } },
    ])
  })

  it("compiles list blocks with nested markdown items", async () => {
    await expectCompiles([
      { id: "l", type: "list", data: { ordered: false, items: ["- Nested root\n  - Nested child", "Plain item", "- Empty root\n    - Deep child"] } },
      { id: "l2", type: "list", data: { ordered: true, items: ["+ First\n  + Nested"], start: 3 } },
    ])
  })

  it("compiles an empty document", async () => {
    await expectCompiles([])
  })

  it("compiles with US letter paper and custom margins", async () => {
    await expectCompiles(
      [{ id: "s", type: "section", data: { heading: "H", content: "Body" } }],
      { paperSize: "us-letter", margin: "compact", customMargins: { top: "1cm", bottom: "1cm", left: "2cm", right: "2cm" } },
    )
  })

  it("compiles with heading numbering styles", async () => {
    await expectCompiles(
      [{ id: "s", type: "section", data: { heading: "H", content: "Body" } }],
      { headingNumbering: "I", figureNumbering: "1", tableNumbering: "1.1.1", mathNumbering: "a" },
    )
  })

  it("compiles bibliography and ref blocks", async () => {
    await expectCompiles([
      { id: "b", type: "bibliography", data: { title: "References", entries: [{ key: "k1", title: "Paper", author: "A", year: "2024", publisher: "P", url: "https://x.com" }] } },
    ])
  })

  it("compiles multi-entry bibliographies with duplicate keys and non-ASCII authors", async () => {
    const { source } = await expectCompiles([
      { id: "s", type: "section", data: { heading: "Sources", content: "Body", label: "sec:src" } },
      { id: "r", type: "ref", data: { target: "sec:src" } },
      {
        id: "b",
        type: "bibliography",
        data: {
          title: "References",
          entries: [
            { key: "k1", title: "First", author: "A", year: "2024" },
            { key: "k1", title: "Duplicate key entry", author: "Åsmund Ødegård", year: "2023" },
            { key: "k1", title: "Second duplicate", author: "田中太郎", year: "2022" },
            { key: "k2", title: "Last", author: "B", year: "2021" },
          ],
        },
      },
    ])
    expect(source.match(/#bibliography\(/g)?.length).toBe(1)
    expect(source).toContain("@article{k1-2,")
    expect(source).toContain("@article{k1-3,")
  })

  it("compiles math with figure labels disabled", async () => {
    await expectCompiles(
      [{ id: "m", type: "math", data: { equation: "E = mc^2", isBlock: true, caption: "Energy" } }],
      { mathLabels: false },
    )
  })

  it("compiles shape and blockquote blocks", async () => {
    await expectCompiles([
      { id: "q", type: "blockquote", data: { quote: "To be or not", citation: "Shakespeare", variant: "bordered", accentColor: "#ff0000" } },
      { id: "d", type: "definition", data: { term: "Term", definition: "Definition text", variant: "card", cardBackground: "#f3f4f6" } },
      { id: "sh", type: "shape", data: { shapeType: "circle", width: "100pt", height: "100pt", fill: "#ff0000", stroke: "#000000", strokeWidth: 2 } },
    ])
  })

  it("compiles resume blocks", async () => {
    await expectCompiles([
      { id: "ct", type: "contact", data: { name: "Alice", title: "Engineer", email: "a@b.c", phone: "123", location: "NYC", links: [{ label: "GitHub", url: "https://github.com" }] } },
      { id: "ex", type: "experience", data: { company: "Acme", location: "NYC", role: "Eng", startDate: "2020", endDate: "2024", description: "Did things", bullets: ["b1"], technologies: ["ts"] } },
      { id: "ed", type: "education", data: { school: "MIT", degree: "BS", field: "CS", startDate: "2016", endDate: "2020", gpa: "4.0" } },
      { id: "pr", type: "project", data: { name: "Proj", role: "Lead", url: "https://proj.com", description: "Desc", bullets: ["x"], technologies: ["rust"] } },
    ])
  })
})

describe("real WASM compiler contract", LONG_TIMEOUT, () => {
  it("returns error diagnostics in line:col-line:col range format", async () => {
    const { source } = render([
      { id: "s", type: "section", data: { heading: "H", content: "Body" } },
      { id: "i", type: "image", data: { _imageId: "missing", _ext: "png", caption: "", width: "100%" } },
    ])
    const outcome = await compileWithRealTypst(source)
    expect(outcome.hasError).toBe(true)
    const errs = outcome.diagnostics.filter((d) => d.severity === "error")
    expect(errs.length).toBeGreaterThan(0)
    for (const d of errs) {
      if (d.range) expect(d.range).toMatch(/^\d+:\d+-\d+:\d+$/)
    }
  })

  it("normalizes invalid accent colors instead of failing the document", async () => {
    const { source } = render(
      [{ id: "s", type: "section", data: { heading: "H", content: "Body" } }],
      { accentColor: "#zzzzzz" },
    )
    expect(source).not.toContain('rgb("#zzzzzz")')
    const outcome = await compileWithRealTypst(source)
    expect(outcome.hasError).toBe(false)
  })

  it("keeps 3-digit hex colors compiling", async () => {
    const { source } = render(
      [{ id: "s", type: "section", data: { heading: "H", content: "Body", variant: "decorative", accentColor: "#f00" } }],
      { accentColor: "#0f0" },
    )
    expect(source).toContain('rgb("#f00")')
    expect(source).toContain('rgb("#0f0")')
    const outcome = await compileWithRealTypst(source)
    expect(outcome.hasError).toBe(false)
  })
})

describe("real WASM source-map attribution", LONG_TIMEOUT, () => {
  it("attributes a real compiler error to the correct block", async () => {
    const blocks = [
      { id: "sec1", type: "section", data: { heading: "First", content: "Intro text" } },
      { id: "img1", type: "image", data: { _imageId: "missing", _ext: "png", caption: "", width: "100%" } },
      { id: "sec2", type: "section", data: { heading: "Last", content: "Outro text" } },
    ]
    const { source, sourceMap } = render(blocks)
    const lines = source.split("\n")
    const markers: Record<string, string> = {
      sec1: "= First",
      img1: 'image("/images/missing.png"',
      sec2: "= Last",
    }

    for (let i = 0; i < sourceMap.length; i++) {
      const entry = sourceMap[i]
      const slice = lines.slice(entry.startLine - 1, entry.endLine).join("\n")
      expect(slice).toContain(markers[entry.blockId])
      if (i > 0) expect(entry.startLine).toBeGreaterThan(sourceMap[i - 1].endLine)
    }

    const outcome = await compileWithRealTypst(source)
    expect(outcome.hasError).toBe(true)

    const result = await diagnoseCompilationErrors(blocks as Block[], "T", undefined, sourceMap, outcome.diagnostics as any)
    expect(result.culprits).toHaveLength(1)
    expect(result.culprits[0].blockId).toBe("img1")
    expect(result.nonBlockError).toBeUndefined()
    expect(result.culprits[0].error).toContain("failed to load")
  })
})
