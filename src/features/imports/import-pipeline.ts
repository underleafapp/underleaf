import { deleteDrafts } from "@/editor/document/repository"
import {
  deleteLocalDocumentV2,
  saveDocumentV2,
  saveLocalDocumentV2,
} from "@/editor/document/storage"
import { toIsoTimestamp, type UnderleafDocument } from "@/editor/document/schema"
import {
  importDocument,
  type CloudOcrResult,
  type DocumentImportOptions,
  type ImportProgress,
} from "@/lib/document-import"
import { importModelToPlateValue, materializeImportedPlateImages } from "@/lib/import-model-to-plate"
import {
  releaseImportPreviews,
  type DocumentImportResult,
  type ImportItem,
  type ImportSource,
  type ImportStats,
  type ImportWarning,
} from "@/lib/import-model"
import { validateImportFile } from "@/lib/import-validation"
import { genDraftId } from "@/lib/utils"

export type ImportPipelineStage = "detect" | "extract" | "local-ocr" | "classify" | "review" | "commit"

export interface ImportPipelineProgress {
  source?: ImportSource
  stage: ImportPipelineStage
  completed: number
  total: number
}

export interface ImportReviewModel {
  source: ImportSource
  file: File
  result: DocumentImportResult
  warnings: ImportWarning[]
  stats: ImportStats
}

export interface ImportPipelineResult {
  source: ImportSource
  file: File
  review: ImportReviewModel
}

export interface ImportPipelineOptions extends Pick<DocumentImportOptions, "localOcr" | "signal" | "onCloudOcrRequired"> {
  onProgress?: (progress: ImportPipelineProgress) => void
}

export interface ImportCommitOptions {
  desktop: boolean
  insertPageBreaks?: boolean
  onProgress?: (progress: ImportPipelineProgress) => void
  draftId?: string
  saveLocal?: typeof saveLocalDocumentV2
  saveRemote?: typeof saveDocumentV2
  deleteLocal?: typeof deleteLocalDocumentV2
  deleteRemote?: typeof deleteDrafts
  materialize?: typeof materializeImportedPlateImages
}

export interface ImportCommitResult {
  draftId: string
  filePath?: string
  version: number
  nodeCount: number
}

/**
 * Shared reverse-import lifecycle. Detection and extraction stay adapter
 * specific, while classification/review and progress are one typed contract
 * for both PDF and DOCX entrypoints.
 */
export async function runImportPipeline(
  file: File,
  options: ImportPipelineOptions = {},
): Promise<ImportPipelineResult> {
  const emit = (progress: ImportPipelineProgress) => options.onProgress?.(progress)
  emit({ stage: "detect", completed: 0, total: 1 })
  const validation = await validateImportFile(file, options.signal)
  if (validation.error) throw new Error(validation.error)
  emit({ source: validation.source, stage: "detect", completed: 1, total: 1 })

  const result = await importDocument(file, {
    signal: options.signal,
    localOcr: options.localOcr,
    onCloudOcrRequired: options.onCloudOcrRequired,
    onProgress: (progress) => emitExtractionProgress(progress, emit),
  })
  emit({ source: result.source, stage: "classify", completed: 1, total: 1 })
  const review = createReviewModel(file, result)
  emit({ source: result.source, stage: "review", completed: 1, total: 1 })
  return { source: result.source, file, review }
}

/** Persist reviewed items through the canonical V2 document/storage boundary. */
export async function commitImportReview(
  pipeline: ImportPipelineResult,
  items: ImportItem[] = pipeline.review.result.items,
  options: ImportCommitOptions,
): Promise<ImportCommitResult> {
  const content = importModelToPlateValue(items, {
    insertPageBreaks: options.insertPageBreaks ?? pipeline.source === "pdf",
  })
  if (content.length === 0) throw new Error("The selected content could not be converted into Plate content")

  const draftId = options.draftId ?? genDraftId()
  const now = toIsoTimestamp()
  const document: UnderleafDocument = {
    version: 2,
    schemaRevision: 2,
    id: draftId as UnderleafDocument["id"],
    title: pipeline.review.result.title || pipeline.file.name.replace(/\.[^.]+$/, "") || "Imported document",
    content: content as UnderleafDocument["content"],
    variables: [],
    publishing: {},
    createdAt: now,
    updatedAt: now,
  }
  const saveLocal = options.saveLocal ?? saveLocalDocumentV2
  const saveRemote = options.saveRemote ?? saveDocumentV2
  const materialize = options.materialize ?? materializeImportedPlateImages
  const deleteLocal = options.deleteLocal ?? deleteLocalDocumentV2
  const deleteRemote = options.deleteRemote ?? deleteDrafts

  options.onProgress?.({ source: pipeline.source, stage: "commit", completed: 0, total: 1 })
  let saved: { version: number; filePath?: string } | undefined
  try {
    saved = options.desktop ? await saveLocal(document) : await saveRemote(document)
    const filePath = saved.filePath ?? draftId
    const updatedContent = await materialize(content, draftId)
    const updated = { ...document, content: updatedContent as UnderleafDocument["content"], updatedAt: toIsoTimestamp() }
    if (options.desktop) {
      await saveLocal(updated, { filePath })
    } else {
      await saveRemote(updated, { clientVersion: saved.version })
    }
    options.onProgress?.({ source: pipeline.source, stage: "commit", completed: 1, total: 1 })
    return { draftId: filePath, filePath: saved.filePath, version: saved.version, nodeCount: updatedContent.length }
  } catch (error) {
    if (options.desktop) await deleteLocal(savedFilePath(saved, draftId)).catch(() => {})
    else await deleteRemote([draftId]).catch(() => {})
    throw error
  } finally {
    releaseImportPreviews(pipeline.review.result.items)
  }
}

/** Replace extraction data after an optional recovery pass (for example,
 * authenticated cloud OCR) without losing the pipeline's typed review state. */
export function updateImportReview(
  pipeline: ImportPipelineResult,
  result: DocumentImportResult,
): ImportPipelineResult {
  const review = createReviewModel(pipeline.file, result)
  return { ...pipeline, source: result.source, review }
}

function createReviewModel(file: File, result: DocumentImportResult): ImportReviewModel {
  const warnings = [...(result.warnings ?? [])]
  const stats = result.stats ?? {
    itemCount: result.items.length,
    pageCount: result.totalPages,
    nodeCount: result.items.length,
    imageCount: result.items.filter((item) => item.kind === "image").length,
    warningCount: warnings.length,
  }
  return { source: result.source, file, result: { ...result, warnings, stats }, warnings, stats }
}

function emitExtractionProgress(
  progress: ImportProgress,
  emit: (progress: ImportPipelineProgress) => void,
): void {
  if (progress.stage !== "extracting" && progress.stage !== "local-ocr") return
  emit({
    source: progress.source,
    stage: progress.stage === "local-ocr" ? "local-ocr" : "extract",
    completed: progress.completed,
    total: progress.total,
  })
}

function savedFilePath(saved: { filePath?: string } | undefined, fallback: string): string {
  return saved?.filePath ?? fallback
}

export type { CloudOcrResult }
