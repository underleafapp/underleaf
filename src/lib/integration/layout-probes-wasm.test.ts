import { describe, it, expect, afterAll } from "vitest"
import { $typst } from "@myriaddreamin/typst.ts/contrib/snippet"
import { CompileFormatEnum } from "@myriaddreamin/typst.ts/compiler"
import { plateToTypst } from "@/editor/export/typst/serialize-document"
import type { Value } from "@/editor/export/typst/types"
import { compileWithRealTypst, stopWasmServer } from "@/test/typst-wasm-server"
import { queryLayoutDiagnostics } from "../typst-layout-probes"

// Real-WASM check that the web compiler (@myriaddreamin/typst-ts-web-compiler
// 0.7.0) supports `query`, so the browser preview reports the same layout
// probes the Node renderer does.

afterAll(() => {
  stopWasmServer()
})

describe("real WASM: layout probes in the web compiler", { timeout: 120_000 }, () => {
  it("reports an overwide equation as a block-scoped layout warning", async () => {
    const wide = Array.from({ length: 60 }, (_, index) => `x_{${index}}`).join(" + ")
    const content = [
      { id: "narrow", type: "equation", texExpression: "a = b", children: [{ text: "" }] },
      { id: "wide", type: "equation", texExpression: wide, children: [{ text: "" }] },
    ] as unknown as Value
    const { source } = plateToTypst(content, {})
    // Initialises the shared compiler singleton with the catalog fonts.
    await compileWithRealTypst("= warm")
    const compiler = await $typst.getCompiler()
    await compiler.reset()
    const main = "/tmp/probes.typ"
    await compiler.addSource(main, source)
    const compiled = await compiler.compile({ mainFilePath: main, format: CompileFormatEnum.pdf, diagnostics: "full" }) as { diagnostics?: Array<{ severity: string }> }
    expect((compiled.diagnostics ?? []).filter((item) => item.severity === "error")).toEqual([])

    const diagnostics = await queryLayoutDiagnostics(compiler, main, source)
    expect(diagnostics).toEqual([expect.objectContaining({ phase: "layout", severity: "warning", blockId: "wide", message: expect.stringContaining("equation") })])
  })
})
