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
import { isCodeFile, EXTENSION_TO_LANGUAGE } from "@/lib/language-map"
import { isImageFile, validateImageFile } from "@/lib/validation"
import { uploadWithRetry } from "@/lib/upload-service"
import { assertImageDecodable } from "@/lib/image-compression"

export const HOME_IMPORT_ACCEPT = ".underleaf,.pdf,.docx,.ts,.tsx,.js,.jsx,.py,.rs,.go,.java,.c,.cpp,.h,.hpp,.css,.html,.json,.md,.txt,.sh,.bash,.rb,.php,.swift,.kt,.scala,.sql,.r,.yaml,.yml,.toml,.xml,.svelte,.vue,.astro,image/*"

export type ImportKind = "underleaf" | "markdown" | "html" | "pdf" | "docx" | "code" | "image" | "text"

export type HomeImportResult =
  | { kind: "draft"; draftId: string; format: ImportKind; nodeCount: number }
  | { kind: "review"; format: "pdf" | "docx"; file: File; result: DocumentImportResult; pipeline: ImportPipelineResult }

export interface ImportRegistryOptions {
  desktop: boolean
  onProgress?: (progress: ImportPipelineProgress) => void
}

interface DraftPlan {
  format: ImportKind
  document: UnderleafDocument
  finalize?: (saved: { version: number; filePath?: string }, draftId: string) => Promise<void>
}

interface ImportAdapter {
  kind: ImportKind
  matches: (file: File) => boolean
  prepare: (file: File, draftId: string, options: ImportRegistryOptions) => Promise<DraftPlan | HomeImportResult>
}

function extension(file: File): string {
  return file.name.split(".").pop()?.toLowerCase() ?? ""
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

function matchesExtension(...extensions: string[]) {
  return (file: File) => extensions.includes(extension(file))
}

const registry: readonly ImportAdapter[] = [
  {
    kind: "underleaf",
    matches: matchesExtension("underleaf"),
    prepare: async (file, draftId) => {
      const parsed = JSON.parse(await file.text()) as unknown
      const validation = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(parsed)
      if (!validation.success) throw new Error("unsupported legacy format")
      const json = validation.data
      return {
        format: "underleaf",
        document: { ...json, id: draftId, createdAt: json.createdAt || toIsoTimestamp(), updatedAt: toIsoTimestamp() },
      }
    },
  },
  {
    kind: "markdown",
    matches: matchesExtension("md", "markdown"),
    prepare: async (file, draftId, options) => {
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
    matches: matchesExtension("html", "htm"),
    prepare: async (file, draftId) => {
      const { htmlToPlateValue } = await import("@/editor/export/html")
      const content = htmlToPlateValue(await file.text())
      return { format: "html", document: draftFor(draftId, titleFor(file), content as UnderleafDocument["content"]) }
    },
  },
  {
    kind: "pdf",
    matches: (file) => file.type === "application/pdf" || extension(file) === "pdf",
    prepare: async (file, _draftId, options) => {
      const pipeline = await runImportPipeline(file, { localOcr: true, onProgress: options.onProgress })
      return { kind: "review", format: "pdf", file, result: pipeline.review.result, pipeline }
    },
  },
  {
    kind: "docx",
    matches: (file) => file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || extension(file) === "docx",
    prepare: async (file, _draftId, options) => {
      const pipeline = await runImportPipeline(file, { localOcr: false, onProgress: options.onProgress })
      return { kind: "review", format: "docx", file, result: pipeline.review.result, pipeline }
    },
  },
  {
    kind: "code",
    matches: isCodeFile,
    prepare: async (file, draftId) => {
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
    matches: isImageFile,
    prepare: async (file, draftId) => {
      const validationError = validateImageFile(file)
      if (validationError) throw new Error(validationError)
      await assertImageDecodable(file)
      const blockId = crypto.randomUUID()
      const result = await uploadWithRetry(blockId, file, { type: "draft-image", draftId, compress: true })
      const content = [{ id: blockId, type: "img", url: result.url, children: [{ text: "" }] }]
      return { format: "image", document: draftFor(draftId, titleFor(file), content as UnderleafDocument["content"]) }
    },
  },
  {
    kind: "text",
    matches: () => true,
    prepare: async (file, draftId) => {
      const content = [{ id: crypto.randomUUID(), type: "p", children: [{ text: await file.text() }] }]
      return { format: "text", document: draftFor(draftId, titleFor(file), content as UnderleafDocument["content"]) }
    },
  },
]

/** Public registry, frozen so adding a format is a single adapter change. */
export const IMPORT_REGISTRY = registry

export function detectImportKind(file: File): ImportKind {
  return registry.find((adapter) => adapter.matches(file))?.kind ?? "text"
}

/** Resolve a file through the registry and persist ordinary draft imports. */
export async function importFileWithRegistry(file: File, options: ImportRegistryOptions): Promise<HomeImportResult> {
  const draftId = genDraftId()
  const adapter = registry.find((candidate) => candidate.matches(file)) ?? registry[registry.length - 1]
  if (!adapter) throw new Error("No file import adapter is registered")
  const prepared = await adapter.prepare(file, draftId, options)
  if (!("document" in prepared)) {
    if (prepared.kind !== "review") throw new Error("Import adapter returned an invalid draft result")
    if (prepared.result.items.length === 0) {
      releaseImportPreviews(prepared.result.items)
      throw new Error(prepared.format === "pdf"
        ? "No content could be extracted from this PDF"
        : "No content could be extracted from this Word document")
    }
    return prepared
  }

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
