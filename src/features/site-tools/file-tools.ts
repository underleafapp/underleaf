import { z } from "zod"
import { isDesktop } from "@/lib/desktop-env"
import { releaseImportPreviews } from "@/lib/import-model"
import type { ImportPipelineResult } from "@/features/imports/import-pipeline"
import type { ApplicationToolPort } from "./application-types"
import type { AgentToolDefinition } from "./runtime"
import { agentRuntime } from "./runtime"
import { useAuthStore } from "@/lib/auth-store"
import { documentRepository } from "@/editor/document/storage"
import { embedTransientDocumentAssets } from "@/lib/durable-document-assets"
import { arePersistedDocumentFieldsEqual } from "@/editor/document/persistence-semantics"
import type { DocumentContent } from "@/editor/document/schema"
import type { Value } from "platejs"
import { stabilizeCreationTimes } from "./creation-times"

const MAX_FILE_BYTES = 8 * 1024 * 1024
const fileFields = {
  filename: z.string().min(1).max(200).refine((name) => !/[\\/\u0000-\u001f]/.test(name)),
  bytesBase64: z.string().min(1).max(Math.ceil(MAX_FILE_BYTES / 3) * 4),
}
const previewSchema = z.strictObject(fileFields)
const commitSchema = z.strictObject({ reviewId: z.string().uuid(), selectedItemIndexes: z.array(z.number().int().nonnegative()).min(1).max(2000).optional() })
const readSchema = z.strictObject({ reviewId: z.string().uuid(), offset: z.number().int().nonnegative().optional(), limit: z.number().int().min(1).max(20).optional() })
const imageSchema = z.strictObject({ ...fileFields, documentId: z.string().min(1).max(500), expectedRevision: z.string().min(1).max(1000) })
const fileProperties = { filename: { type: "string", minLength: 1, maxLength: 200 }, bytesBase64: { type: "string", minLength: 1, maxLength: Math.ceil(MAX_FILE_BYTES / 3) * 4 } }
export const FILE_TOOL_DEFINITIONS: AgentToolDefinition[] = [
  { name: "previewDocumentImport", description: "Extract a PDF or Word file (up to 8 MiB) through the regular import pipeline. Returns a temporary review ID and bounded item previews; no document is saved until commitDocumentImport. Cloud OCR is not invoked automatically.", inputSchema: { type: "object", properties: fileProperties, required: ["filename", "bytesBase64"], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: "commitDocumentImport", description: "Save a previously previewed PDF/Word import as a new native document, optionally selecting item indexes, then open it after saving the current document. Retrying the same review and selection does not create another draft.", inputSchema: { type: "object", properties: { reviewId: { type: "string" }, selectedItemIndexes: { type: "array", minItems: 1, maxItems: 2000, items: { type: "integer", minimum: 0 } } }, required: ["reviewId"], additionalProperties: false }, annotations: { readOnlyHint: false, idempotentHint: true } },
  { name: "readImportReview", description: "Read up to 20 extracted import items by range before committing. Images return metadata; temporary image data is retained inside the app. Long items are truncated explicitly.", inputSchema: { type: "object", properties: { reviewId: { type: "string" }, offset: { type: "integer", minimum: 0 }, limit: { type: "integer", minimum: 1, maximum: 20 } }, required: ["reviewId"], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: "uploadDocumentImage", description: "Upload a PNG, JPEG, GIF, or WebP image (up to 8 MiB) through the app's existing media storage for the current document. Returns a native image node to insert with applyDocumentChanges; this tool does not change editor content.", inputSchema: { type: "object", properties: { ...fileProperties, documentId: { type: "string" }, expectedRevision: { type: "string" } }, required: ["filename", "bytesBase64", "documentId", "expectedRevision"], additionalProperties: false }, annotations: { readOnlyHint: false } },
]

function decodeFile(filename: string, encoded: string, mime: string): File {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) throw new Error("Provide canonical base64 file bytes.")
  const decoded = atob(encoded)
  if (!decoded.length || decoded.length > MAX_FILE_BYTES) throw new Error("Files must be between 1 byte and 8 MiB.")
  return new File([Uint8Array.from(decoded, (char) => char.charCodeAt(0))], filename, { type: mime })
}

interface Review {
  pipeline: ImportPipelineResult
  createdAt: number
  committed?: { documentId: string; selection: string; nodeCount: number }
  prepared?: DocumentContent
  selection?: string
}

export function createFileToolService(port: ApplicationToolPort) {
  const reviews = new Map<string, Review>()
  const controllers = new Set<AbortController>()
  let disposed = false
  let busy = false
  const identity = useAuthStore.getState().effectiveUserId
  const assertActive = (signal: AbortSignal) => { if (disposed || signal.aborted || useAuthStore.getState().effectiveUserId !== identity) throw new DOMException("Agent file work cancelled.", "AbortError") }
  const clear = (id: string, entry: Review) => { releaseImportPreviews(entry.pipeline.review.result.items); reviews.delete(id) }
  return {
    async execute(name: string, args: unknown, external?: AbortSignal): Promise<unknown> {
      const controller = new AbortController()
      const abort = () => controller.abort()
      external?.addEventListener("abort", abort, { once: true })
      if (external?.aborted) controller.abort()
      const signal = controller.signal
      if (busy) { external?.removeEventListener("abort", abort); return { success: false, error: { code: "BUSY", message: "Wait for the current file operation to finish." } } }
      busy = true
      controllers.add(controller)
      const timer = setTimeout(abort, 120_000)
      let savedImport: Review["committed"]
      let attemptedImportId: string | undefined
      try {
        assertActive(signal)
        for (const [id, entry] of reviews) if (Date.now() - entry.createdAt > 10 * 60_000) clear(id, entry)
        if (name === "previewDocumentImport") {
          const input = previewSchema.parse(args)
          const extension = input.filename.split(".").at(-1)?.toLowerCase()
          if (extension !== "pdf" && extension !== "docx") throw new Error("Use a PDF or Word (.docx) file.")
          const file = decodeFile(input.filename, input.bytesBase64, extension === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
          const { runImportPipeline } = await import("@/features/imports/import-pipeline")
          const pipeline = await runImportPipeline(file, { signal, localOcr: true })
          try {
            assertActive(signal)
          } catch (error) {
            releaseImportPreviews(pipeline.review.result.items)
            throw error
          }
          if (reviews.size >= 3) { const oldest = reviews.entries().next().value!; clear(...oldest) }
          const reviewId = crypto.randomUUID()
          reviews.set(reviewId, { pipeline, createdAt: Date.now() })
          return { success: true, reviewId, title: pipeline.review.result.title, itemCount: pipeline.review.result.items.length, warnings: pipeline.review.warnings.slice(0, 20), items: pipeline.review.result.items.slice(0, 40).map((item, index) => ({ index, kind: item.kind, page: item.page, confidence: item.confidence, preview: JSON.stringify(item).slice(0, 400) })), truncated: pipeline.review.result.items.length > 40 }
        }
        if (name === "commitDocumentImport") {
          const input = commitSchema.parse(args)
          const review = reviews.get(input.reviewId)
          if (!review) throw new Error("This import review expired. Preview the file again.")
          const indexes = input.selectedItemIndexes ?? review.pipeline.review.result.items.map((_, index) => index)
          if (new Set(indexes).size !== indexes.length || indexes.some((index) => index >= review.pipeline.review.result.items.length) || indexes.length === 0) throw new Error("Select valid, distinct item indexes from the import review.")
          const selection = JSON.stringify(indexes)
          if (review.selection && review.selection !== selection) throw new Error("This review was already prepared with a different selection.")
          review.selection = selection
          if (!review.committed) {
            attemptedImportId = input.reviewId
            const { commitImportReview } = await import("@/features/imports/import-pipeline")
            const result = await commitImportReview(review.pipeline, indexes.map((index) => review.pipeline.review.result.items[index]), {
              desktop: isDesktop(), draftId: input.reviewId,
              materialize: async (content) => {
                assertActive(signal)
                if (!review.prepared) review.prepared = await embedTransientDocumentAssets(content) as DocumentContent
                assertActive(signal)
                return review.prepared as Value
              },
              saveRemote: async (document) => {
                assertActive(signal)
                document = stabilizeCreationTimes(document, identity)
                const existing = await documentRepository.load(document.id, { signal, retryNotFound: true })
                assertActive(signal)
                if (existing.ok) {
                  if (!arePersistedDocumentFieldsEqual(existing.document, document, { includeIdentity: false })) throw new Error("This review's target document has changed. Preview a new import instead.")
                  savedImport = review.committed = { documentId: document.id, nodeCount: document.content.length, selection }
                  return { version: existing.cloudVersion }
                }
                if (existing.reason !== "not-found") throw new Error("Could not verify this import's existing save.")
                const saved = await documentRepository.save(document, { mutationId: input.reviewId, signal })
                savedImport = review.committed = { documentId: document.id, nodeCount: document.content.length, selection }
                return saved
              },
            })
            review.committed = { documentId: result.draftId, nodeCount: result.nodeCount, selection }
          }
          const saved = review.committed
          savedImport = saved
          assertActive(signal)
          const opened = await port.openDocument(saved.documentId, signal)
          return { success: opened.success, saved: true, opened: opened.success, documentId: saved.documentId, nodeCount: saved.nodeCount }
        }
        if (name === "readImportReview") {
          const input = readSchema.parse(args)
          const review = reviews.get(input.reviewId)
          if (!review) throw new Error("This import review expired. Preview the file again.")
          const offset = input.offset ?? 0
          const items = review.pipeline.review.result.items.slice(offset, offset + (input.limit ?? 20)).map((item, index) => {
            const value = item.kind === "image" ? { ...item, preview: undefined, dataUrl: undefined } : item
            const text = JSON.stringify(value)
            return { index: offset + index, item: text.length <= 12_000 ? value : undefined, preview: text.slice(0, 12_000), truncated: text.length > 12_000 }
          })
          return { success: true, reviewId: input.reviewId, total: review.pipeline.review.result.items.length, items }
        }
        if (name === "uploadDocumentImage") {
          const input = imageSchema.parse(args)
          const binding = agentRuntime.getEditor()
          const read = () => {
            assertActive(signal)
            if (!binding?.isCurrent()) throw new Error("Open the target document first.")
            const current = binding.port.read()
            if (!current.writable || current.documentId !== input.documentId || current.revision !== input.expectedRevision) throw new Error("The document changed or editing is locked. Read the current revision and retry.")
          }
          read()
          const extension = input.filename.split(".").at(-1)?.toLowerCase() ?? ""
          const mime = ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" } as Record<string, string>)[extension]
          if (!mime) throw new Error("Use PNG, JPEG, GIF, or WebP image bytes.")
          const file = decodeFile(input.filename, input.bytesBase64, mime)
          const { assertImageDecodable } = await import("@/lib/image-compression")
          await assertImageDecodable(file)
          read()
          const { uploadBlob } = await import("@/lib/upload-service")
          const uploaded = await uploadBlob(crypto.randomUUID(), file, { type: "draft-image", draftId: input.documentId, signal, compress: true })
          read()
          return { success: true, documentId: input.documentId, revision: input.expectedRevision, url: uploaded.url, node: { id: crypto.randomUUID(), type: "img", url: uploaded.url, children: [{ text: "" }] } }
        }
        throw new Error("Unknown file tool.")
      } catch (error) {
        return { success: false, ...(savedImport ? { saved: true, opened: false, documentId: savedImport.documentId, nodeCount: savedImport.nodeCount } : attemptedImportId ? { documentId: attemptedImportId, saveConfirmed: false } : {}), error: { code: controller.signal.aborted ? "CANCELLED" : "FILE_OPERATION_FAILED", message: error instanceof Error ? error.message.slice(0, 1000) : "The file operation failed." } }
      } finally {
        clearTimeout(timer)
        busy = false
        controllers.delete(controller)
        external?.removeEventListener("abort", abort)
      }
    },
    cancel() { for (const controller of controllers) controller.abort() },
    dispose() { disposed = true; for (const controller of controllers) controller.abort(); for (const [id, entry] of reviews) clear(id, entry) },
  }
}
