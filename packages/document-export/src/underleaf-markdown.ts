import type { AnyPluginConfig, Value } from "platejs"
import { hasUnsafeMarkdownPasteSyntax, isClearlyStructuredMarkdown } from "./markdown-paste-heuristics"
import { joinBlocks, fenceNode, serializeBlocks as serializeRawBlocks, type CompactBlock } from "./underleaf-md-blocks"
import { canonicalBlock } from "./underleaf-md-compare"
import { parseUnderleafMarkdown, type UnderleafParseContext, type UnderleafParseResult } from "./underleaf-md-parse"
import { preprocessMarkdown } from "./underleaf-md-preprocess"
import { collectElementIds, isRecord } from "./underleaf-md-shared"
import { exportUnderleafMarkdown, type MarkdownExportOptions } from "./underleaf-md-export"

export type { CompactBlock } from "./underleaf-md-blocks"
export type { UnderleafParseContext, UnderleafParseResult } from "./underleaf-md-parse"
export type { MarkdownDiagnostic } from "./underleaf-md-shared"
export { joinBlocks } from "./underleaf-md-blocks"
export type { MarkdownExportOptions } from "./underleaf-md-export"

export interface SerializeOptions {
  /** Every element ID in the whole document, so refs to other pages stay refs. */
  documentIds?: Iterable<string>
}

export interface PasteOptions {
  explicit?: boolean
  citationKeys?: Iterable<string>
  hasBibliography?: boolean
}

export interface UnderleafPaste {
  nodes: Value
  /** BibTeX to merge into the document's existing bibliography. */
  bibtexImports: string[]
}

function fixJoins(blocks: CompactBlock[]): CompactBlock[] {
  return blocks.map((block, index) => (block.fenced || blocks[index - 1]?.fenced ? { ...block, joinPrevious: "\n\n" } : block))
}

/**
 * The Underleaf Markdown codec bound to a Plate plugin set: one grammar for
 * agent reads and writes and for web paste. `serialize*` is self-verifying —
 * a block whose Markdown does not parse back to the same node is kept as an
 * `underleaf` JSON fence instead.
 */
export function createUnderleafMarkdownCodec(runtime: { plugins: readonly AnyPluginConfig[] }) {
  const { plugins } = runtime
  const parse = (markdown: string, context?: UnderleafParseContext): UnderleafParseResult => parseUnderleafMarkdown(markdown, plugins, context)

  function serializeBlocks(nodes: readonly unknown[], options: SerializeOptions = {}): CompactBlock[] {
    let blocks = serializeRawBlocks(nodes)
    const pageIds = collectElementIds([...nodes])
    const existingIds = [...(options.documentIds ?? [])].filter((id) => !pageIds.has(id))
    for (let pass = 0; pass < 3; pass += 1) {
      blocks = fixJoins(blocks)
      let parsed: unknown[]
      try { parsed = parse(joinBlocks(blocks), { existingIds }).content as unknown[] } catch { parsed = [] }
      const byId = new Map<string, unknown>()
      for (const node of parsed) if (isRecord(node) && typeof node.id === "string" && !byId.has(node.id)) byId.set(node.id, node)
      let changed = false
      blocks = blocks.map((block, index) => {
        if (block.fenced) return block
        const original = nodes[index]
        const roundTrip = block.id === undefined ? undefined : byId.get(block.id)
        if (roundTrip !== undefined && canonicalBlock(original) === canonicalBlock(roundTrip)) return block
        changed = true
        return { ...block, markdown: fenceNode(original), fenced: true }
      })
      if (!changed) break
    }
    return fixJoins(blocks)
  }

  function pasteMarkdown(markdown: string, existingIds: Iterable<string>, options: PasteOptions = {}): UnderleafPaste | null {
    const prepared = preprocessMarkdown(markdown).source
    const structured = options.explicit === true || preprocessMarkdown(markdown).fences.length > 0 || isClearlyStructuredMarkdown(prepared)
    if (!structured || hasUnsafeMarkdownPasteSyntax(prepared)) return null
    try {
      const result = parse(markdown, {
        existingIds,
        ...(options.citationKeys ? { citationKeys: options.citationKeys } : {}),
        ...(options.hasBibliography ? { hasBibliography: true } : {}),
        knownBareCitationsOnly: true,
        onIdConflict: "regenerate",
      })
      if (result.diagnostics.some((diagnostic) => diagnostic.severity === "error" && diagnostic.code === "markdown-invalid-content")) return null
      if (!result.content.length && !result.bibtexImports.length) return null
      return { nodes: result.content, bibtexImports: result.bibtexImports }
    } catch {
      return null
    }
  }

  return Object.freeze({
    parse,
    serializeBlocks,
    serialize: (nodes: readonly unknown[], options?: SerializeOptions) => joinBlocks(serializeBlocks(nodes, options)),
    /** A whole document as a Markdown file for people (front matter, no unused block IDs). */
    exportDocument: (nodes: readonly unknown[], options?: MarkdownExportOptions) => exportUnderleafMarkdown((content) => serializeBlocks(content), nodes, options),
    pasteMarkdown,
  })
}
