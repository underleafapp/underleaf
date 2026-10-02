import { deleteDrafts } from "@/editor/document/repository"
import {
  deleteLocalDocumentV2,
  saveDocumentV2,
  saveLocalDocumentV2,
} from "@/editor/document/storage"
import {
  toIsoTimestamp,
  UNDERLEAF_DOCUMENT_SCHEMA,
  type UnderleafDocument,
} from "@/editor/document/schema"
import { runImportPipeline, type ImportPipelineProgress, type ImportPipelineResult } from "./import-pipeline"
import { releaseImportPreviews, type DocumentImportResult } from "@/lib/import-model"
import { genDraftId } from "@/lib/utils"
import { EXTENSION_TO_LANGUAGE } from "@/lib/language-map"
import { validateImageFile } from "@/lib/validation"
import { blobDataUrl, embedTransientDocumentAssets, embedOwnedDocumentAssets } from "@/lib/durable-document-assets"
import { assertImageDecodable } from "@/lib/image-compression"

export type ImportKind = "underleaf" | "markdown" | "html" | "pdf" | "docx" | "code" | "image" | "text"

export interface ImportReviewMetadata {
  /** Default pagination behavior for non-interactive import entrypoints. */
  insertPageBreaks: boolean
  /** Whether the review surface can offer the cloud OCR recovery action. */
  cloudOcr: boolean
  /** User-facing failure text when extraction yields no reviewable items. */
  emptyMessage: string
  /** Additional source-specific analytics, supplied by the adapter. */
  analytics?: {
    partial?: boolean
    localOcr?: boolean
  }
}

export type HomeImportResult =
  | { kind: "draft"; draftId: string; format: ImportKind; nodeCount: number }
  | { kind: "review"; format: "pdf" | "docx"; file: File; result: DocumentImportResult; pipeline: ImportPipelineResult; metadata: ImportReviewMetadata }

export interface ImportRegistryOptions {
  desktop: boolean
  onProgress?: (progress: ImportPipelineProgress) => void
}

interface DraftPlan {
  format: ImportKind
  document: UnderleafDocument
  finalize?: (saved: { version: number; filePath?: string }, draftId: string) => Promise<void>
}

/**
 * A format converter owns detection metadata and conversion only. UI entry
 * points consume the registry/use case below and never need format-specific
 * branches or parser imports.
 */
export interface ImportConverter {
  kind: ImportKind
  /** Extensions used for deterministic dispatch before MIME fallback. */
  extensions: readonly string[]
  /** Patterns shown to users by file inputs; may be broader than dispatch. */
  acceptedExtensions: readonly string[]
  mimeTypes?: readonly string[]
  convert: (file: File, draftId: string, options: ImportRegistryOptions) => Promise<DraftPlan | HomeImportResult>
}

function extension(file: File): string {
  const name = file.name.trim().toLowerCase()
  const dot = name.lastIndexOf(".")
  return dot > -1 ? name.slice(dot + 1) : ""
}

function titleFor(file: File): string {
  return file.name.replace(/\.[^.]+$/, "") || "Untitled"
}

function draftFor(draftId: string, title: string, content: UnderleafDocument["content"], now = toIsoTimestamp()): UnderleafDocument {
  return {
    version: 2,
    schemaRevision: 2,
    id: draftId,
    title,
    content,
    variables: [],
    publishing: {},
    createdAt: now,
    updatedAt: now,
  }
}

const CODE_ACCEPT_EXTENSIONS = ["ts", "tsx", "js", "jsx", "py", "rs", "go", "java", "c", "cpp", "h", "hpp", "css", "html", "json", "sh", "bash", "rb", "php", "swift", "kt", "scala", "sql", "r", "yaml", "yml", "toml", "xml", "svelte", "vue", "astro"] as const
const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "gif", "webp", "svg", "avif", "bmp", "tiff", "tif", "heic", "heif"] as const

function matchesMime(file: File, mimeTypes: readonly string[] | undefined): boolean {
  return mimeTypes?.some((mime) => mime.endsWith("/*")
    ? file.type.startsWith(mime.slice(0, -1))
    : file.type === mime) ?? false
}

export function detectImportConverter(file: File): ImportConverter {
  const fileExtension = extension(file)
  // An explicit supported extension wins over a possibly stale or generic
  // browser MIME type (for example, a `.docx` reported as `application/zip`).
  const byExtension = registry.find((adapter) => adapter.extensions.includes(fileExtension))
  if (byExtension) return byExtension
  return registry.find((adapter) => matchesMime(file, adapter.mimeTypes)) ?? textAdapter
}

const registry: readonly ImportConverter[] = [
  {
    kind: "underleaf",
    extensions: ["underleaf"],
    acceptedExtensions: ["underleaf"],
    convert: async (file, draftId) => {
      const parsed = JSON.parse(await file.text()) as unknown
      const validation = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(parsed)
      if (!validation.success) throw new Error("unsupported legacy format")
      const json = validation.data
      return {
        format: "underleaf",
        document: { ...json, content: await embedOwnedDocumentAssets(json.content), id: draftId, createdAt: json.createdAt || toIsoTimestamp(), updatedAt: toIsoTimestamp() },
      }
    },
  },
  {
    kind: "markdown",
    extensions: ["md", "markdown"],
    acceptedExtensions: ["md", "markdown"],
    convert: async (file, draftId, options) => {
      const { importMarkdownToPlateValue, materializeMarkdownImages } = await import("@/editor/export/markdown")
      const content = await importMarkdownToPlateValue(await file.text(), draftId, undefined, { materialize: false })
      const document = draftFor(draftId, titleFor(file), content as UnderleafDocument["content"])
      return {
        format: "markdown",
        document,
        finalize: async (saved) => {
          await materializeMarkdownImages(content, draftId)
          const updated = { ...document, content: content as UnderleafDocument["content"], updatedAt: toIsoTimestamp() }
          if (options.desktop) {
            await saveLocalDocumentV2(updated, { filePath: saved.filePath })
          } else {
            await saveDocumentV2(updated, { clientVersion: saved.version })
          }
        },
      }
    },
  },
  {
    kind: "html",
    extensions: ["html", "htm"],
    acceptedExtensions: ["html", "htm"],
    convert: async (file, draftId) => {
      const { htmlToPlateValue } = await import("@/editor/export/html")
      const content = htmlToPlateValue(await file.text())
      return { format: "html", document: draftFor(draftId, titleFor(file), content as UnderleafDocument["content"]) }
    },
  },
  {
    kind: "pdf",
    extensions: ["pdf"],
    acceptedExtensions: ["pdf"],
    mimeTypes: ["application/pdf"],
    convert: async (file, _draftId, options) => {
      const pipeline = await runImportPipeline(file, { localOcr: true, onProgress: options.onProgress })
      const result = pipeline.review.result
      return {
        kind: "review",
        format: "pdf",
        file,
        result,
        pipeline,
        metadata: {
          insertPageBreaks: true,
          cloudOcr: true,
          emptyMessage: "No content could be extracted from this PDF",
          analytics: {
            partial: result.pages.some((page) => page.engine === "failed"),
            localOcr: true,
          },
        },
      }
    },
  },
  {
    kind: "docx",
    extensions: ["docx"],
    acceptedExtensions: ["docx"],
    mimeTypes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    convert: async (file, _draftId, options) => {
      const pipeline = await runImportPipeline(file, { localOcr: false, onProgress: options.onProgress })
      return {
        kind: "review",
        format: "docx",
        file,
        result: pipeline.review.result,
        pipeline,
        metadata: { insertPageBreaks: false, cloudOcr: false, emptyMessage: "No content could be extracted from this Word document" },
      }
    },
  },
  {
    kind: "code",
    extensions: Object.keys(EXTENSION_TO_LANGUAGE),
    acceptedExtensions: [...CODE_ACCEPT_EXTENSIONS],
    convert: async (file, draftId) => {
      if (file.size > 1024 * 1024) throw new Error(`${file.name}: File must be smaller than 1MB`)
      const language = EXTENSION_TO_LANGUAGE[extension(file)] || extension(file)
      const content = [{
        id: crypto.randomUUID(),
        type: "code_block",
        lang: language,
        children: (await file.text()).split("\n").map((line) => ({ type: "code_line", children: [{ text: line }] })),
      }]
      return { format: "code", document: draftFor(draftId, titleFor(file), content as UnderleafDocument["content"]) }
    },
  },
  {
    kind: "image",
    extensions: [...IMAGE_EXTENSIONS],
    acceptedExtensions: ["image/*"],
    mimeTypes: ["image/*"],
    convert: async (file, draftId) => {
      const validationError = validateImageFile(file)
      if (validationError) throw new Error(validationError)
      await assertImageDecodable(file)
      const blockId = crypto.randomUUID()
      const url = await blobDataUrl(file)
      const content = [{ id: blockId, type: "img", url, children: [{ text: "" }] }]
      return { format: "image", document: draftFor(draftId, titleFor(file), content as UnderleafDocument["content"]) }
    },
  },
  {
    kind: "text",
    extensions: ["txt", "typ", "tex"],
    acceptedExtensions: ["txt", "typ", "tex"],
    convert: async (file, draftId) => {
      const content = [{ id: crypto.randomUUID(), type: "p", children: [{ text: await file.text() }] }]
      return { format: "text", document: draftFor(draftId, titleFor(file), content as UnderleafDocument["content"]) }
    },
  },
]

const textAdapter = registry[registry.length - 1]

/** All picker patterns are derived from the same adapter registry. */
export const HOME_IMPORT_ACCEPT = [...new Set(registry.flatMap((adapter) => adapter.acceptedExtensions.map((value) => value.includes("*") ? value : `.${value}`)))].join(",")

/** Public registry, frozen so adding a format is a single adapter change. */
export const IMPORT_REGISTRY = registry

export function detectImportKind(file: File): ImportKind {
  return detectImportConverter(file).kind
}

/** Resolve a file through the registry and persist ordinary draft imports. */
export async function importFileWithRegistry(file: File, options: ImportRegistryOptions): Promise<HomeImportResult> {
  const draftId = genDraftId()
  const converter = detectImportConverter(file)
  const prepared = await converter.convert(file, draftId, options)
  if (!("document" in prepared)) {
    if (prepared.kind !== "review") throw new Error("Import adapter returned an invalid draft result")
    if (prepared.result.items.length === 0) {
      releaseImportPreviews(prepared.result.items)
      throw new Error(prepared.metadata.emptyMessage)
    }
    return prepared
  }

  await embedTransientDocumentAssets(prepared.document.content)
  const saved = options.desktop
    ? await saveLocalDocumentV2(prepared.document)
    : await saveDocumentV2(prepared.document)
  try {
    if (prepared.finalize) await prepared.finalize(saved, draftId)
  } catch (error) {
    if (options.desktop) {
      await deleteLocalDocumentV2(saved.filePath ?? draftId).catch(() => {})
    } else {
      await deleteDrafts([draftId]).catch(() => {})
    }
    throw error
  }
  return {
    kind: "draft",
    format: prepared.format,
    draftId: saved.filePath ?? draftId,
    nodeCount: prepared.document.content.length,
  }
}
