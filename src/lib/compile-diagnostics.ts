import { submitCompile } from "./api"
import type { Block } from "@/types/block"
import type { PdfOptions } from "./api"
import { CompileError } from "./typst"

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

function flattenBlockIds(blocks: Block[]): string[] {
  return blocks.map(b => b.id)
}

function findBlockInfo(blocks: Block[], id: string): { type: string; name?: string } | undefined {
  const b = blocks.find(b => b.id === id)
  if (!b) return undefined
  return { type: b.type, name: b.name }
}

function disableBlocks(blocks: Block[], disabledIds: Set<string>): Block[] {
  return blocks.map((b) => ({ ...b, disabled: disabledIds.has(b.id) }))
}

async function tryCompile(
  title: string,
  blocks: Block[],
  pdfOptions?: PdfOptions,
): Promise<string | null> {
  try {
    await submitCompile(title, blocks, pdfOptions)
    return null
  } catch (err) {
    if (err instanceof CompileError) {
      return err.details || err.message
    }
    return err instanceof Error ? err.message : "Unknown compilation error"
  }
}

export async function diagnoseCompilationErrors(
  blocks: Block[],
  title: string,
  pdfOptions?: PdfOptions,
): Promise<DiagnosisResult> {
  const allIds = flattenBlockIds(blocks)

  const baselineError = await tryCompile(
    title,
    disableBlocks(blocks, new Set(allIds)),
    pdfOptions,
  )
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
