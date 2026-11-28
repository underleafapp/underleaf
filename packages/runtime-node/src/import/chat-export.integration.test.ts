import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { FileImportReviewStore } from "./review-store"
import { createNodeImportService, IMPORT_NEXT_STEPS } from "./service"
import { buildClaudeDocsDocx } from "./fixtures/chat-export/build-docx"

// The fixtures are synthetic (see the comment in build-docx.ts); no real Claude Docs export was available.
const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))) })

type Node = { type?: string; text?: string; children?: Node[]; [key: string]: unknown }

async function preview(fileName: string, bytes: Uint8Array, commit = false) {
  const root = await mkdtemp(join(tmpdir(), "underleaf-chat-import-"))
  roots.push(root)
  const service = createNodeImportService({
    reviews: new FileImportReviewStore(root),
    principalId: () => "local:/workspace",
    commit: async (_review, request) => ({ target: { kind: "local", path: request.destination?.kind === "local" ? request.destination.path : "x.underleaf" }, revision: "r1" }),
  })
  try {
    const review = await service.preview({ source: { fileName, mimeType: "application/octet-stream", bytes } })
    const committed = commit
      ? await service.commit({ reviewId: review.reviewId, sourceDigest: review.sourceDigest, operationId: "op-1", destination: { kind: "local", path: join(root, "out.underleaf") } })
      : undefined
    return { review, committed }
  } finally {
    await service.close()
  }
}

const flat = (nodes: readonly unknown[]): Node[] => (nodes as Node[]).flatMap((node) => [node, ...(node.children ? flat(node.children) : [])])
const types = (nodes: readonly unknown[]) => flat(nodes).map((node) => node.type).filter(Boolean)
const textOf = (node: Node): string => node.text ?? (node.children ?? []).map(textOf).join("")

describe("Claude Docs and chat Markdown export", () => {
  it("imports tables, math in every delimiter, nested lists, code, image, quote and footnote", async () => {
    const bytes = new Uint8Array(await readFile(new URL("./fixtures/chat-export/claude-docs-export.md", import.meta.url)))
    const { review, committed } = await preview("claude-docs-export.md", bytes, true)
    const content = review.candidate.content as unknown as Node[]
    const json = JSON.stringify(content)

    expect(review.candidate.title).toBe("Quarterly Analysis of Search Algorithms")
    expect(types(content)).toEqual(expect.arrayContaining(["h1", "h2", "table", "th", "td", "code_block", "blockquote", "img", "footnoteReference", "footnoteDefinition", "a"]))
    // Math: $..$ and \(..\) inline, $$..$$ and \[..\] display; the price stays text.
    const equations = flat(content).filter((node) => node.type === "inline_equation" || node.type === "equation")
    expect(equations.map((node) => node.texExpression)).toEqual(["O(\\log n)", "O(n)", "T(n) = T(n/2) + 1", "\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}", "O(n \\log n)", "k"])
    expect(json).toContain("A price of $5 and $10 is not math.")
    expect(json).toContain("\\\\(code\\\\)")
    expect(json).not.toContain("SYNTHETIC")
    expect(json).not.toContain("{/*")
    // Table: alignment and bold survive.
    expect(json).toContain('"align":"right"')
    // Nested list: three levels, numbering restarts inside, bullets under numbers.
    const items = content.filter((node) => typeof node.listStyleType === "string")
    expect(items.map((node) => [node.listStyleType, node.indent, node.listStart])).toEqual([
      ["decimal", 1, 1], ["decimal", 2, 1], ["decimal", 2, 2], ["disc", 3, undefined], ["disc", 3, undefined],
      ["decimal", 1, 2], ["disc", 2, undefined], ["disc", 2, undefined], ["decimal", 1, 3],
    ])
    expect(review.assets).toHaveLength(1)
    expect(committed?.nextSteps).toBe(IMPORT_NEXT_STEPS)
    expect(committed?.nextSteps?.join(" ")).toContain("check --target <target> --against generic-article")
  })
})

describe("Word export (synthetic .docx)", () => {
  it("imports headings, marks, links, nested lists, tables, code, quote, image, footnote and equations", async () => {
    const { review } = await preview("claude-docs-export.docx", await buildClaudeDocsDocx())
    const content = review.candidate.content as unknown as Node[]
    const json = JSON.stringify(content)

    expect(review.candidate.title).toBe("Quarterly Analysis of Search Algorithms")
    expect(json).not.toContain("**")
    expect(json).not.toMatch(/\]\(https?:/)
    expect(types(content)).toEqual(expect.arrayContaining(["h1", "a", "table", "th", "td", "code_block", "blockquote", "img", "footnoteReference", "footnoteDefinition", "inline_equation", "equation"]))
    expect(flat(content).filter((node) => node.type === "a").map((node) => node.url)).toEqual(["https://en.wikipedia.org/wiki/Binary_search_algorithm"])
    // Header row detected from the bold first row; monospaced run and Source Code style both become code.
    expect(flat(content).filter((node) => node.type === "th")).toHaveLength(2)
    expect(textOf(content.find((node) => node.type === "code_block")!)).toContain("print(binary_search")
    // Word equations: inline stays inline, a lone equation paragraph is display math.
    expect(flat(content).filter((node) => node.type === "inline_equation").map((node) => node.texExpression)).toEqual(["O ( n )"])
    expect(flat(content).filter((node) => node.type === "equation").map((node) => node.texExpression)).toEqual(["{x}^{2} = \\frac{a}{{b}_{1}}"])
    const items = content.filter((node) => typeof node.listStyleType === "string")
    expect(items.map((node) => [node.listStyleType, node.indent, node.listStart])).toEqual([
      ["decimal", 1, 1], ["decimal", 2, 1], ["disc", 3, undefined], ["decimal", 1, 2],
    ])
    expect(content.some((node) => node.type === "img")).toBe(true)
    expect(review.assets).toHaveLength(1)
    // Missing-style notices are info, not warnings; nothing else is reported for this file.
    expect(review.diagnostics.every((item) => item.severity === "info")).toBe(true)
  })

  it("keeps an equation it cannot convert as plain text and says so", async () => {
    const { Document, Packer, Paragraph, Math: DocxMath, MathRun, TextRun } = await import("docx")
    const { default: JSZip } = await import("jszip")
    const doc = new Document({ sections: [{ children: [new Paragraph({ children: [new TextRun("Fine "), new DocxMath({ children: [new MathRun("a")] })] })] }] })
    const zip = await JSZip.loadAsync(await Packer.toBuffer(doc))
    const xml = await zip.file("word/document.xml")!.async("string")
    // An OMML element the converter does not know (group character).
    zip.file("word/document.xml", xml.replace(/<m:oMath>[\s\S]*?<\/m:oMath>/, "<m:oMath><m:groupChr><m:e><m:r><m:t>zz</m:t></m:r></m:e></m:groupChr></m:oMath>"))
    const { review } = await preview("odd.docx", await zip.generateAsync({ type: "uint8array" }))
    expect(textOf((review.candidate.content as unknown as Node[])[0]!)).toBe("Fine zz")
    expect(JSON.stringify(review.candidate.content)).not.toContain("inline_equation")
    expect(review.diagnostics).toContainEqual(expect.objectContaining({ code: "docx-math-fallback", severity: "warning", message: expect.stringContaining("zz") }))
  })
})
