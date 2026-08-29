import type { SourceMapEntry } from "@/lib/templates/render"
import type { TypstDiagnostic } from "@/lib/typst"
import type { Block } from "@/types/block"

export interface BlockCulprit {
  blockId: string
  blockType: string
  blockName?: string
  error: string
}

export interface DiagnosisResult {
  culpritCount: number
  culprits: BlockCulprit[]
  allClean: boolean
  nonBlockError?: string
}

function findBlockInfo(blocks: Block[], id: string): { type: string; name?: string } | undefined {
  const b = blocks.find(b => b.id === id)
  if (!b) return undefined
  return { type: b.type, name: b.name }
}

const MESSAGE_TRANSLATIONS: Array<{ pattern: RegExp; hint: string }> = [
  {
    pattern: /label `<(.+?)>` does not exist in the document/,
    hint: "references label `$1`, which no longer exists — the labeled block was deleted, renamed, or disabled. Re-point this reference to an existing label.",
  },
]

function translateDiagnosticMessage(message: string): string {
  for (const { pattern, hint } of MESSAGE_TRANSLATIONS) {
    const match = message.match(pattern)
    if (match) return hint.replace(/\$(\d+)/g, (_, i) => match[Number(i)] ?? "")
  }
  return message
}

function parseDiagnosticLine(range: string | undefined): number | null {
  if (!range) return null

  let line: number | null = null

  if (/^\d+:\d+-\d+:\d+$/.test(range)) {
    line = parseInt(range.split(":")[0], 10)
  } else if (/^\d+:\d+$/.test(range)) {
    line = parseInt(range.split(":")[0], 10)
  } else if (/^\d+$/.test(range)) {
    line = parseInt(range, 10)
  } else {
    const m = range.match(/line\s+(\d+)/i)
    if (m) line = parseInt(m[1], 10)
  }

  if (line === null || !Number.isFinite(line)) return null
  // The WASM compiler reports 0-based line numbers; the source map is 1-based.
  return line + 1
}

function findCulpritBlocks(
  errorDiagnostics: TypstDiagnostic[],
  sourceMap: SourceMapEntry[],
  blocks: Block[],
): { culprits: BlockCulprit[]; nonBlockError?: string } {
  const culpritMap = new Map<string, string[]>()

  for (const diag of errorDiagnostics) {
    const message = translateDiagnosticMessage(diag.message)
    const line = parseDiagnosticLine(diag.range)
    if (line === null) {
      const existing = culpritMap.get("__non_block__") || []
      existing.push(message)
      culpritMap.set("__non_block__", existing)
      continue
    }

    let matched = false
    for (const entry of sourceMap) {
      if (line >= entry.startLine && line <= entry.endLine) {
        const existing = culpritMap.get(entry.blockId) || []
        existing.push(message)
        culpritMap.set(entry.blockId, existing)
        matched = true
        break
      }
    }

    if (!matched) {
      const existing = culpritMap.get("__non_block__") || []
      existing.push(message)
      culpritMap.set("__non_block__", existing)
    }
  }

  const nonBlockErrors = culpritMap.get("__non_block__")
  culpritMap.delete("__non_block__")

  const culprits: BlockCulprit[] = []
  for (const [blockId, messages] of culpritMap) {
    const info = findBlockInfo(blocks, blockId)
    culprits.push({
      blockId,
      blockType: info?.type || "unknown",
      blockName: info?.name,
      error: messages.join("; "),
    })
  }

  return {
    culprits,
    nonBlockError: nonBlockErrors?.join("\n"),
  }
}

export async function diagnoseCompilationErrors(
  blocks: Block[],
  title: string,
  pdfOptions?: any,
  sourceMap?: SourceMapEntry[],
  diagnostics?: TypstDiagnostic[],
): Promise<DiagnosisResult> {
  if (diagnostics) {
    const errorDiagnostics = diagnostics.filter((d) => d.severity === "error")
    if (!sourceMap) {
      return {
        culpritCount: 0,
        culprits: [],
        allClean: false,
        nonBlockError: errorDiagnostics.map((diagnostic) => diagnostic.message).join("\n")
          || "Compilation failed before Typst diagnostics were available.",
      }
    }
    if (errorDiagnostics.length === 0) {
      return { culpritCount: 0, culprits: [], allClean: true }
    }
    const { culprits, nonBlockError } = findCulpritBlocks(errorDiagnostics, sourceMap, blocks)
    return {
      culpritCount: culprits.length,
      culprits,
      allClean: culprits.length === 0 && !nonBlockError,
      ...(nonBlockError ? { nonBlockError } : {}),
    }
  }

  const allIds = blocks.map(b => b.id)

  const baselineError = await tryCompile(title, disableBlocks(blocks, new Set(allIds)), pdfOptions)
  if (baselineError) {
    return {
      culpritCount: 0,
      culprits: [],
      allClean: false,
      nonBlockError: baselineError,
    }
  }

  const culprits: BlockCulprit[] = []
  const alwaysDisabled = new Set(allIds)

  for (const bid of allIds) {
    alwaysDisabled.delete(bid)
    const testBlocks = disableBlocks(blocks, alwaysDisabled)
    const error = await tryCompile(title, testBlocks, pdfOptions)
    if (error) {
      alwaysDisabled.add(bid)
      const info = findBlockInfo(blocks, bid)
      culprits.push({
        blockId: bid,
        blockType: info?.type || "unknown",
        blockName: info?.name,
        error,
      })
    }
  }

  return {
    culpritCount: culprits.length,
    culprits,
    allClean: culprits.length === 0,
  }
}

function disableBlocks(blocks: Block[], disabledIds: Set<string>): Block[] {
  return blocks.map((b) => ({ ...b, disabled: disabledIds.has(b.id) }))
}

async function tryCompile(
  title: string,
  blocks: Block[],
  pdfOptions?: any,
): Promise<string | null> {
  try {
    const { submitCompile } = await import("@/lib/api")
    await submitCompile(title, blocks, pdfOptions)
    return null
  } catch (err) {
    if (err instanceof Error) {
      if ((err as any).name === "CompileError") {
        return (err as any).details || err.message
      }
      return err.message
    }
    return "Unknown compilation error"
  }
}
