import { collectBlockLabels } from "@/lib/block-labels"
import { getBlockLimit, getImageLimit } from "@/lib/plan-limits"
import { sanitizeLabel } from "@/lib/templates/escape-typst"
import { validateBlocks, validatePdfOptions } from "@/lib/validation"
import type { BlockCulprit } from "@/lib/compile-diagnostics"
import type { UploadProgress } from "@/lib/upload-store"
import type { PdfOptions } from "@/lib/api"
import type { Block } from "@/types/block"
import type { TypstDiagnostic } from "@/lib/typst"

export type DocumentHealthSeverity = "error" | "warning" | "progress"

export interface DocumentHealthIssue {
  id: string
  severity: DocumentHealthSeverity
  title: string
  detail: string
  blockId?: string
  action?: "retry-save"
}

export interface DocumentUsage {
  used: number
  limit: number
}

export interface DocumentHealthSnapshot {
  issues: DocumentHealthIssue[]
  errorCount: number
  warningCount: number
  progressCount: number
  blockUsage: DocumentUsage
  imageUsage: DocumentUsage
}

export interface BuildDocumentHealthInput {
  title: string
  blocks: Block[]
  pdfOptions: PdfOptions
  saveStatus: "idle" | "saving" | "saved" | "error"
  uploads: Record<string, UploadProgress>
  compileError: string | null
  culprits: BlockCulprit[] | null
  diagnostics: TypstDiagnostic[]
  plan?: string
  online?: boolean
  dirty?: boolean
  contentRevision?: number
  lastCompileRevision?: number | null
  compileInProgress?: boolean
}

function blockDisplayName(block: Block): string {
  if (block.name?.trim()) return block.name.trim()
  const data = block.data as Record<string, unknown>
  const candidate = [data.heading, data.title, data.caption, data.term, data.name]
    .find((value) => typeof value === "string" && value.trim())
  return typeof candidate === "string" ? candidate.trim() : block.type
}

function usageIssue(kind: "block" | "image", used: number, limit: number): DocumentHealthIssue | null {
  if (!Number.isFinite(limit)) return null
  const noun = kind === "block" ? "blocks" : "images"
  if (used > limit) {
    return {
      id: `limit:${kind}:exceeded`,
      severity: "error",
      title: `${kind === "block" ? "Block" : "Image"} limit exceeded`,
      detail: `${used} of ${limit} ${noun} are in this document. Remove ${used - limit} before exporting.`,
    }
  }
  if (used === limit) {
    return {
      id: `limit:${kind}:reached`,
      severity: "warning",
      title: `${kind === "block" ? "Block" : "Image"} limit reached`,
      detail: `${used} of ${limit} ${noun} are in use.`,
    }
  }
  return null
}

export function buildDocumentHealth(input: BuildDocumentHealthInput): DocumentHealthSnapshot {
  const {
    title,
    blocks,
    pdfOptions,
    saveStatus,
    uploads,
    compileError,
    culprits,
    diagnostics,
    plan,
    online = true,
    dirty = false,
    contentRevision = 0,
    lastCompileRevision = null,
    compileInProgress = false,
  } = input
  const issues: DocumentHealthIssue[] = []
  const activeBlocks = blocks.filter((block) => !block.disabled)
  const blockById = new Map(blocks.map((block) => [block.id, block]))

  if (!title.trim()) {
    issues.push({
      id: "document:title",
      severity: "error",
      title: "Document title is missing",
      detail: "Add a title before compiling or exporting.",
    })
  }

  if (!online) {
    issues.push({
      id: "sync:offline",
      severity: "warning",
      title: "Working offline",
      detail: "Keep this tab open, then retry the save after the connection returns.",
    })
  }
  if (saveStatus === "error") {
    issues.push({
      id: "sync:error",
      severity: "error",
      title: "Changes are not saved",
      detail: "The last save failed. Retry before closing this document.",
      action: "retry-save",
    })
  } else if (saveStatus === "saving") {
    issues.push({
      id: "sync:saving",
      severity: "progress",
      title: "Saving changes",
      detail: "Underleaf is syncing the latest document revision.",
    })
  } else if (dirty) {
    issues.push({
      id: "sync:pending",
      severity: "progress",
      title: "Changes are waiting to save",
      detail: "Underleaf will save after you pause typing.",
    })
  }

  const validation = validateBlocks(blocks)
  for (const [blockId, detail] of Object.entries(validation.errors)) {
    const block = blockById.get(blockId)
    issues.push({
      id: `block:${blockId}:validation`,
      severity: "error",
      title: block ? `${blockDisplayName(block)} needs attention` : "Block needs attention",
      detail,
      blockId,
    })
  }

  for (const [field, detail] of Object.entries(validatePdfOptions(pdfOptions))) {
    issues.push({
      id: `pdf:${field}`,
      severity: "error",
      title: "Document setting is invalid",
      detail: `${field}: ${detail}`,
    })
  }

  const labels = new Set(collectBlockLabels(blocks, {
    headingNumbering: pdfOptions.headingNumbering,
    figureLabels: pdfOptions.figureLabels,
    tableLabels: pdfOptions.tableLabels,
    mathLabels: pdfOptions.mathLabels,
  }).map((entry) => entry.label))
  for (const block of activeBlocks) {
    if (block.type !== "ref") continue
    const rawTarget = String((block.data as Record<string, unknown>).target ?? "").trim()
    const target = sanitizeLabel(rawTarget)
    if (!rawTarget || !target) {
      issues.push({
        id: `block:${block.id}:empty-reference`,
        severity: "warning",
        title: `${blockDisplayName(block)} has no target`,
        detail: "Choose a labeled block or remove this empty reference.",
        blockId: block.id,
      })
    } else if (!labels.has(target)) {
      issues.push({
        id: `block:${block.id}:dangling-reference`,
        severity: "error",
        title: `${blockDisplayName(block)} points to a missing label`,
        detail: `No referenceable block emits “${rawTarget}”.`,
        blockId: block.id,
      })
    }
  }

  for (const block of activeBlocks) {
    if (block.type !== "image") continue
    const data = block.data as Record<string, unknown>
    const hasLocalFile = Boolean(data.file)
    const hasUploadedSource = Boolean(data.imageUrl)
    const upload = uploads[block.id]
    const hasTrackedUpload = upload && upload.status !== "done"
    if (hasLocalFile && !hasUploadedSource && !hasTrackedUpload) {
      issues.push({
        id: `block:${block.id}:local-image`,
        severity: "error",
        title: `${blockDisplayName(block)} is not uploaded`,
        detail: "Retry the image upload before compiling or exporting.",
        blockId: block.id,
      })
    } else if (!hasLocalFile && !hasUploadedSource && !hasTrackedUpload) {
      issues.push({
        id: `block:${block.id}:empty-image`,
        severity: "warning",
        title: `${blockDisplayName(block)} has no image`,
        detail: "Choose an image or remove the empty block.",
        blockId: block.id,
      })
    }
  }

  for (const upload of Object.values(uploads)) {
    const block = blockById.get(upload.blockId)
    if (!block || block.disabled) continue
    if (upload.status === "error") {
      issues.push({
        id: `upload:${upload.blockId}:error`,
        severity: "error",
        title: `${blockDisplayName(block)} failed to upload`,
        detail: upload.error || "Try choosing the image again.",
        blockId: upload.blockId,
      })
    } else if (upload.status === "pending" || upload.status === "uploading" || upload.status === "compressing") {
      const progress = Number.isFinite(upload.progress) ? Math.max(0, Math.min(100, Math.round(upload.progress))) : 0
      issues.push({
        id: `upload:${upload.blockId}:progress`,
        severity: "progress",
        title: `${blockDisplayName(block)} is ${upload.status === "compressing" ? "being prepared" : "uploading"}`,
        detail: upload.status === "compressing" ? "Optimizing the image before upload." : `${progress}% complete.`,
        blockId: upload.blockId,
      })
    }
  }

  if (compileInProgress) {
    issues.push({
      id: "compile:progress",
      severity: "progress",
      title: "Compiling document",
      detail: "Checking the latest revision and refreshing the PDF preview.",
    })
  }
  const compileResultsAreCurrent = lastCompileRevision !== null && lastCompileRevision === contentRevision
  if (compileResultsAreCurrent) {
    const culpritIds = new Set<string>()
    for (const culprit of culprits ?? []) {
      if (!blockById.has(culprit.blockId)) continue
      culpritIds.add(culprit.blockId)
      issues.push({
        id: `compile:${culprit.blockId}`,
        severity: "error",
        title: `${culprit.blockName?.trim() || blockDisplayName(blockById.get(culprit.blockId)!)} failed to compile`,
        detail: culprit.error,
        blockId: culprit.blockId,
      })
    }
    if (compileError && culpritIds.size === 0) {
      issues.push({
        id: "compile:document",
        severity: "error",
        title: "The last compile failed",
        detail: compileError,
      })
    }

    const compileWarnings = diagnostics.filter((diagnostic) => diagnostic.severity === "warning")
    if (compileWarnings.length > 0) {
      issues.push({
        id: "compile:warnings",
        severity: "warning",
        title: `${compileWarnings.length} compile warning${compileWarnings.length === 1 ? "" : "s"}`,
        detail: compileWarnings[0].message,
      })
    }
  }

  const blockLimit = getBlockLimit(plan)
  const imageLimit = getImageLimit(plan)
  const imageCount = blocks.filter((block) => block.type === "image").length
  const blockLimitIssue = usageIssue("block", blocks.length, blockLimit)
  const imageLimitIssue = usageIssue("image", imageCount, imageLimit)
  if (blockLimitIssue) issues.push(blockLimitIssue)
  if (imageLimitIssue) issues.push(imageLimitIssue)

  const severityRank: Record<DocumentHealthSeverity, number> = { error: 0, warning: 1, progress: 2 }
  issues.sort((a, b) => severityRank[a.severity] - severityRank[b.severity])

  return {
    issues,
    errorCount: issues.filter((issue) => issue.severity === "error").length,
    warningCount: issues.filter((issue) => issue.severity === "warning").length,
    progressCount: issues.filter((issue) => issue.severity === "progress").length,
    blockUsage: { used: blocks.length, limit: blockLimit },
    imageUsage: { used: imageCount, limit: imageLimit },
  }
}
