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

  return line && Number.isFinite(line) ? line : null
}

function findCulpritBlocks(
  errorDiagnostics: TypstDiagnostic[],
  sourceMap: SourceMapEntry[],
  blocks: Block[],
): { culprits: BlockCulprit[]; nonBlockError?: string } {
  const culpritMap = new Map<string, string[]>()

  for (const diag of errorDiagnostics) {
    const line = parseDiagnosticLine(diag.range)
    if (line === null) {
      const existing = culpritMap.get("__non_block__") || []
      existing.push(diag.message)
      culpritMap.set("__non_block__", existing)
      continue
    }

    let matched = false
    for (const entry of sourceMap) {
      if (line >= entry.startLine && line <= entry.endLine) {
        const existing = culpritMap.get(entry.blockId) || []
        existing.push(diag.message)
        culpritMap.set(entry.blockId, existing)
        matched = true
        break
      }
    }

    if (!matched) {
      const existing = culpritMap.get("__non_block__") || []
      existing.push(diag.message)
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
  if (sourceMap && diagnostics) {
    const errorDiagnostics = diagnostics.filter((d) => d.severity === "error")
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

  const { submitCompile } = await import("@/lib/api")
  const { CompileError } = await import("@/lib/typst")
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
