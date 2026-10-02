import { saveDocumentV2, saveLocalDocumentV2 } from "@/editor/document/storage"
import { CONTENT_SCHEMA, toIsoTimestamp, type UnderleafDocument } from "@/editor/document/schema"
import { captureSentryException } from "@/lib/sentry"
import { genDraftId } from "@/lib/utils"
import { importModelToPlateValue } from "@/lib/import-model-to-plate"
import type { ImportItem } from "@/lib/import-model"
import { isDesktop } from "@/lib/desktop-env"
import { toast } from "sonner"
import { embedTransientDocumentAssets } from "@/lib/durable-document-assets"
import { commitImportReview, type ImportPipelineResult } from "@/features/imports/import-pipeline"

interface ImportReviewSource {
  result: { title: string; items: ImportItem[] }
  pipeline?: ImportPipelineResult
}

interface CompleteImportReviewOptions {
  source: ImportReviewSource
  items: ImportItem[]
  insertPageBreaks: boolean
  invalidateDrafts: () => void
  clearImport: () => void
  releasePreviews: () => void
  navigateToDraft: (draft: string) => Promise<unknown>
}

export async function completeImportReview({
  source,
  items,
  insertPageBreaks,
  invalidateDrafts,
  clearImport,
  releasePreviews,
  navigateToDraft,
}: CompleteImportReviewOptions): Promise<void> {
  if (source.pipeline) {
    const saved = await commitImportReview(source.pipeline, items, { desktop: isDesktop(), insertPageBreaks })
    invalidateDrafts()
    clearImport()
    await navigateToDraft(saved.draftId)
    toast.success(`Imported "${source.result.title}"`)
    return
  }

  const content = importModelToPlateValue(items, { insertPageBreaks })
  if (content.length === 0) throw new Error("The selected content could not be converted into Plate content")
  await embedTransientDocumentAssets(content)
  const newId = genDraftId()
  const now = toIsoTimestamp()
  const doc: UnderleafDocument = {
    version: 2,
    schemaRevision: 2,
    id: newId,
    title: source.result.title,
    content: CONTENT_SCHEMA.parse(content),
    variables: [],
    publishing: {},
    createdAt: now,
    updatedAt: now,
  }
  let draftPath: string
  try {
    const saved = isDesktop() ? await saveLocalDocumentV2(doc) : await saveDocumentV2(doc)
    draftPath = saved.filePath ?? newId
    invalidateDrafts()
  } catch (error) {
    captureSentryException(error instanceof Error ? error : new Error(String(error)), { context: "pdfImport" })
    throw error
  } finally {
    releasePreviews()
  }
  clearImport()
  try {
    await navigateToDraft(draftPath)
    toast.success(`Imported "${source.result.title}"`)
  } catch (error) {
    captureSentryException(error instanceof Error ? error : new Error(String(error)), { context: "pdfImport" })
    toast.error("The document was created, but opening it failed. Find it in your documents list.")
  }
}
