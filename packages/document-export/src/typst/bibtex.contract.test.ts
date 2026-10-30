import path from "node:path"
import { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import type { Value } from "platejs"
import { describe, expect, it } from "vitest"
import { parseBibtex } from "@underleaf/document-core/bibtex"
import { referenceIssues } from "@underleaf/document-core/references"
import { CONTENT_SCHEMA } from "@underleaf/document-core/schema"
import { plateToTypst } from "./serialize-document"
import { BIBTEX_CORPUS, BIBTEX_CORPUS_KEYS } from "../../../document-core/src/bibtex-corpus.test-data"

/**
 * Contract: BibTeX that Underleaf imports compiles. The whole corpus is cited
 * and rendered in two very different styles, and every entry must be listed.
 */

const FONT_DIRECTORY = path.resolve(__dirname, "../../../../public/fonts/catalog")
const text = (value: string) => ({ text: value })

async function compileText(nodes: unknown[]): Promise<string> {
  const { source } = plateToTypst(nodes as Value, { title: "Corpus", publishing: {} })
  const compiler = NodeCompiler.create({ workspace: "/", fontArgs: [{ fontPaths: [FONT_DIRECTORY] }] })
  try {
    compiler.addSource("/main.typ", source)
    const result = compiler.compile({ mainFilePath: "/main.typ" })
    const error = result.takeDiagnostics()
    if (result.hasError() || !result.result) throw new Error(`Typst compile failed: ${JSON.stringify(error ? compiler.fetchDiagnostics(error) : [])}`)
    const pdf = await getDocument({ data: new Uint8Array(compiler.pdf(result.result)), useSystemFonts: false }).promise
    const parts: string[] = []
    for (let page = 1; page <= pdf.numPages; page += 1) {
      const content = await (await pdf.getPage(page)).getTextContent()
      for (const item of content.items) if ("str" in item) parts.push(item.str)
    }
    await pdf.destroy()
    return parts.join("").replace(/\s+/g, "")
  } finally {
    compiler.evictCache(0)
  }
}

const alphanumeric = (value: string) => value.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "")

describe("BibTeX corpus compile contract", () => {
  const { entries, diagnostics } = parseBibtex(BIBTEX_CORPUS)

  it("imports every corpus key exactly, in order, with no errors", () => {
    expect(entries.map((entry) => entry.key)).toEqual([...BIBTEX_CORPUS_KEYS])
    expect(diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([])
  })

  it.each(["ieee", "apa"] as const)("cites every entry and compiles in %s without errors", async (style) => {
    const content = [
      { id: "p", type: "p", children: [text("Cited: "), ...entries.flatMap((entry) => [{ type: "cite", keys: [entry.key], children: [text("")] }, text(" ")])] },
      { id: "bib", type: "bibliography", style, entries, children: [text("")] },
    ]
    expect(CONTENT_SCHEMA.safeParse(content).success).toBe(true)
    expect(referenceIssues(content)).toEqual([])
    const compact = alphanumeric(await compileText(content))
    // Every imported entry is listed: its title (or leading words) reaches the PDF.
    for (const entry of entries) {
      // Inline math in a title is typeset, so identify those entries by their venue instead.
      const probe = alphanumeric(entry.title.includes("$") ? entry.venue ?? entry.key : entry.title).slice(0, 14)
      expect(compact, `${style}: ${entry.key}`).toContain(probe)
    }
    // IEEE numbers the list 1..N, so the final entry carries the final number.
    if (style === "ieee") expect(compact).toContain("30cokafor")
  }, 60_000)
})

describe("BibTeX keys and text that reach Typst", () => {
  const KEYS = ["10.1145/3290605.3300233", "2020smith", "a+b", "o'neil", "x@y;z=1", "a[1]|b", "q$p^2*r&s!", "`tick`", "a<b>?"]

  it("resolves BibTeX-legal keys end to end: parse, cite, bibliography", async () => {
    const source = KEYS.map((key, index) => `@article{${key}, title = {Resolved Title Number ${index}}, author = {Doe, Jane}, year = 2020, journal = {J}}`).join("\n")
    const { entries, diagnostics } = parseBibtex(source)
    expect(entries.map((entry) => entry.key)).toEqual(KEYS)
    expect(diagnostics).toEqual([])
    const content = [
      { id: "p", type: "p", children: [text("Cited: "), ...entries.flatMap((entry) => [{ type: "cite", keys: [entry.key], children: [text("")] }, text(" ")])] },
      { id: "bib", type: "bibliography", style: "ieee", entries, children: [text("")] },
    ]
    expect(referenceIssues(content)).toEqual([])
    const compact = alphanumeric(await compileText(content))
    for (let index = 0; index < KEYS.length; index += 1) expect(compact).toContain(`resolvedtitlenumber${index}`)
    expect(compact).not.toContain("?")
  }, 60_000)

  it("keeps the bibliography when text carries characters YAML rejects", async () => {
    const hostile = "Edge \u007f \u0085 \u009f \ufffe \ud800 case"
    const parsed = parseBibtex(`@misc{h, title = {${hostile} Title}, author = {Doe${"\u007f"}, Jane}, note = {n\u0085n}}`)
    expect(parsed.entries).toHaveLength(1)
    const content = [
      { id: "p", type: "p", children: [text("See "), { type: "cite", keys: ["h"], children: [text("")] }] },
      { id: "bib", type: "bibliography", style: "ieee", entries: parsed.entries, children: [text("")] },
    ]
    expect(alphanumeric(await compileText(content))).toContain("edgecasetitle")
  }, 60_000)
})
