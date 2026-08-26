import { describe, it, expect, afterAll } from "vitest"
import { compileWithRealTypst, stopWasmServer } from "@/test/typst-wasm-server"

// Real-WASM probe of Typst's reference semantics. The editor's ref-target
// picker (src/lib/block-labels.ts) only offers labels that `#ref` can
// actually resolve, so the emission rules of src/lib/templates/* must match
// what the compiler accepts. These cases pin that reality: if Typst ever
// changes reference behavior, these tests fail loudly instead of silently
// shipping broken targets.
//
// Findings pinned here (verified against the bundled compiler):
//   - headings are referenceable ONLY when heading numbering is enabled —
//     renderPageSetup always emits `#set heading(numbering: ...)`, so the
//     app's headings are always referenceable (probed with parity below)
//   - figures with `numbering: none` are NOT referenceable — the picker must
//     drop labels when figure/table/math labels are turned off
//   - plain blocks, paragraphs, align-wrapped elements and inline equations
//     are NOT referenceable
//   - duplicate labels compile fine (the picker still dedupes client-side)

afterAll(() => {
  stopWasmServer()
})

const LONG_TIMEOUT = { timeout: 120_000 }

async function outcomeFor(source: string) {
  return compileWithRealTypst(source)
}

function errorText(diagnostics: Array<{ severity: string; message: string }>): string {
  return diagnostics
    .filter((d) => d.severity === "error")
    .map((d) => d.message)
    .join("\n")
}

// Production parity: renderPageSetup always enables heading numbering.
const WITH_HEADING_NUMBERING = `#set heading(numbering: "1.1")\n`

describe("real WASM: Typst reference semantics", LONG_TIMEOUT, () => {
  it("references a heading label", async () => {
    const outcome = await outcomeFor(`${WITH_HEADING_NUMBERING}= Intro <sec:intro>\n#ref(<sec:intro>)`)
    expect(outcome.hasError, errorText(outcome.diagnostics)).toBe(false)
  })

  it("references a heading nested inside a block (bg-section case)", async () => {
    const outcome = await outcomeFor(
      `${WITH_HEADING_NUMBERING}#block(fill: rgb("#eeeeee"), inset: 8pt, radius: 4pt)[\n  = Intro <sec:b>\n  body\n]\n#ref(<sec:b>)`,
    )
    expect(outcome.hasError, errorText(outcome.diagnostics)).toBe(false)
  })

  it("refuses to reference a heading when numbering is disabled", async () => {
    const outcome = await outcomeFor(`#set heading(numbering: none)\n= Intro <sec:h>\n#ref(<sec:h>)`)
    expect(outcome.hasError).toBe(true)
    expect(errorText(outcome.diagnostics)).toContain("cannot reference heading without numbering")
  })

  it("refuses to reference a plain block", async () => {
    const outcome = await outcomeFor(
      `#block(fill: rgb("#eeeeee"), inset: 8pt, radius: 4pt)[\n  hi\n] <x>\n#ref(<x>)`,
    )
    expect(outcome.hasError).toBe(true)
    expect(errorText(outcome.diagnostics)).toContain("cannot reference")
  })

  it("refuses to reference a paragraph", async () => {
    const outcome = await outcomeFor(`hello <p>\n#ref(<p>)`)
    expect(outcome.hasError).toBe(true)
    expect(errorText(outcome.diagnostics)).toContain("cannot reference")
  })

  it("refuses to reference an align-wrapped element", async () => {
    const outcome = await outcomeFor(`#align(center)[hi] <a>\n#ref(<a>)`)
    expect(outcome.hasError).toBe(true)
    expect(errorText(outcome.diagnostics)).toContain("cannot reference")
  })

  it("references a caption-less figure", async () => {
    const outcome = await outcomeFor(`#figure(text[hi], caption: none) <f>\n#ref(<f>)`)
    expect(outcome.hasError, errorText(outcome.diagnostics)).toBe(false)
  })

  it("refuses to reference a figure with numbering: none", async () => {
    const outcome = await outcomeFor(
      `#figure(text[hi], caption: none, numbering: none) <f2>\n#ref(<f2>)`,
    )
    expect(outcome.hasError).toBe(true)
    expect(errorText(outcome.diagnostics)).toContain("cannot reference figure without numbering")
  })

  it("references a figure nested inside align (image/mermaid/drawing case)", async () => {
    const outcome = await outcomeFor(
      `#align(center)[\n  #figure(text[hi], caption: none) <f3>\n]\n#ref(<f3>)`,
    )
    expect(outcome.hasError, errorText(outcome.diagnostics)).toBe(false)
  })

  it("refuses to reference an inline equation", async () => {
    const outcome = await outcomeFor(`#show math.equation: set text(font: "Latin Modern Math")\n$x$ <e>\n#ref(<e>)`)
    expect(outcome.hasError).toBe(true)
    expect(errorText(outcome.diagnostics)).toContain("cannot reference")
  })

  it("fails to compile a reference to a missing label", async () => {
    const outcome = await outcomeFor(`#ref(<nope>)`)
    expect(outcome.hasError).toBe(true)
  })

  it("compiles duplicate labels (client-side dedup is on us)", async () => {
    const outcome = await outcomeFor(`${WITH_HEADING_NUMBERING}= A <dup>\n\n= B <dup>`)
    expect(outcome.hasError, errorText(outcome.diagnostics)).toBe(false)
  })
})
