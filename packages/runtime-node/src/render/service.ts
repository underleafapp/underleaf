import type { Value } from "platejs"
import JSZip from "jszip"
import { createHash } from "node:crypto"
import { stat } from "node:fs/promises"
import { isAbsolute } from "node:path"
import type {
  OperationContext,
  RenderRequest,
  RenderResult,
  RenderService,
} from "@underleaf/application-core/render"
import { documentRevision } from "@underleaf/document-core/digest"
import { parseFrontMatter } from "@underleaf/document-core/front-matter"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import { FONT_CATALOG, resolveFontFamily } from "@underleaf/document-export/fonts"
import { resolveTheme } from "@underleaf/document-core/theme"
import { underleafMarkdown } from "@underleaf/document-export/headless-underleaf-markdown"
import { HEADLESS_STATIC_DOCX_EDITOR_KIT } from "@underleaf/document-export/headless-editor-kit"
import { RuntimeError, checkAbort } from "../errors"
import { normalizeDocumentAssets } from "../assets/normalize"
import { printPageGeometry } from "@underleaf/document-export/print/print-css"
import { renderWithTypst } from "./typst-engine"
import { assertPixelBudget, assertPpi, requestedPages } from "./pages"
import { HeadlessMermaidRenderer } from "./mermaid"
import { normalizeMediaAssetsForDocx, prepareMediaAssets, validateDocumentAssets, type PreparedMediaAsset } from "./media"
import { exportDiagnostics } from "./diagnostics"
import { renderLatexZip } from "./latex"
import { parseRenderOptions } from "./options"

const FONT_CATALOG_VERSION = `sha256:${createHash("sha256").update(JSON.stringify(FONT_CATALOG)).digest("hex")}`
const EXPORT_ENGINE_VERSION = "underleaf-document-export/v2"
const PRINT_ENGINE_VERSION = "underleaf-typst/v1"
const PDF_MIME_TYPE = "application/pdf"
const DOCX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
const UTF8 = new TextEncoder()
const MIME_BY_FORMAT = {
  pdf: PDF_MIME_TYPE,
  png: "image/png",
  markdown: "text/markdown;charset=utf-8",
  docx: DOCX_MIME_TYPE,
} as const

let headlessDocxCodec: Promise<import("@underleaf/document-export/docx").DocxCodec> | undefined

function docxCodec(): Promise<import("@underleaf/document-export/docx").DocxCodec> {
  return headlessDocxCodec ??= import("@underleaf/document-export/docx")
    .then(({ createDocxCodec }) => createDocxCodec({ editorPlugins: HEADLESS_STATIC_DOCX_EDITOR_KIT }))
    .catch((cause: unknown) => {
      headlessDocxCodec = undefined
      throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The DOCX codec could not be loaded in this installation.", { cause })
    })
}

export interface NodeRenderServiceOptions {
  /** Absolute path to the shipped `public/fonts` directory. */
  fontDirectory: string
  compilerTimeoutMs?: number
  /** Where the standalone executable extracts its native files (the Typst engine). */
  cacheDirectory?: string
}

export interface NodeRenderService extends RenderService {
  close(): Promise<void>
}

interface GeneratedArtifact {
  fileName: string
  mimeType: string
  bytes: Uint8Array
  pageCount?: number
  diagnostics: RenderResult["diagnostics"]
  rendererVersion: string
  fontCatalogVersion?: string
  templateVersion?: string
}

function filenameStem(title: string): string {
  const safe = title
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 120)
  return safe || "untitled-document"
}

function digestBytes(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex")
}

function bytesForDataUrl(asset: Pick<PreparedMediaAsset, "mimeType" | "bytes">): string {
  return `data:${asset.mimeType};base64,${Buffer.from(asset.bytes).toString("base64")}`
}

function contentWithEmbeddedAssets(
  content: readonly unknown[],
  assets: readonly { nodeId: string; mimeType: string; bytes: Uint8Array }[],
): Value {
  const assetsByNodeId = new Map(assets.map((asset) => [asset.nodeId, bytesForDataUrl(asset)]))
  const visit = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(visit)
    if (typeof value !== "object" || value === null) return value
    const node = value as Record<string, unknown>
    const children = Array.isArray(node.children) ? node.children.map(visit) : node.children
    const url = typeof node.id === "string" ? assetsByNodeId.get(node.id) : undefined
    if (!url) return { ...node, ...(Array.isArray(children) ? { children } : {}) }
    if (node.type === "img") {
      return { ...node, url, imageUrl: url, preview: url, ...(Array.isArray(children) ? { children } : {}) }
    }
    if (node.type === "mermaid" || node.type === "drawing" || node.type === "barchart") {
      return { ...node, renderedMediaUrl: url, ...(Array.isArray(children) ? { children } : {}) }
    }
    return { ...node, ...(Array.isArray(children) ? { children } : {}) }
  }
  return visit(content) as Value
}

/** PNG pages are already deflated, so recompressing them costs time and saves almost nothing. */
async function createZip(entries: readonly { path: string; bytes: Uint8Array }[], compression: "DEFLATE" | "STORE" = "DEFLATE"): Promise<Uint8Array> {
  const zip = new JSZip()
  const deterministicTimestamp = new Date("2000-01-01T00:00:00.000Z")
  for (const entry of entries) {
    zip.file(entry.path, entry.bytes, { date: deterministicTimestamp })
  }
  return zip.generateAsync({
    type: "uint8array",
    compression,
    ...(compression === "DEFLATE" ? { compressionOptions: { level: 6 } } : {}),
    streamFiles: true,
  })
}

async function validateCapture(request: RenderRequest, context?: OperationContext): Promise<UnderleafDocument> {
  checkAbort(context?.signal)
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(request.capture.document)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new RuntimeError("DOCUMENT_INVALID", `The captured V2 document is invalid${issue ? `: ${issue.message}` : "."}`)
  }
  const actualRevision = await documentRevision(parsed.data)
  if (actualRevision !== request.capture.revision) {
    throw new RuntimeError("STALE_REVISION", "The document capture does not match its declared revision.")
  }
  return parsed.data
}

/**
 * A resume or invoice is one page by design; say so when the printed document runs longer, since
 * nothing else in a write result shows it. One page per such block, plus a cover page when set.
 */
function pageSpillDiagnostics(document: UnderleafDocument, pageCount: number): RenderResult["diagnostics"][number][] {
  type Block = { type?: unknown; kind?: unknown; id?: unknown; children?: unknown }
  const blocks = (document.content as Block[]).filter((node) => node.type !== "p" || JSON.stringify(node.children) !== '[{"text":""}]')
  const pages = blocks.filter((node) => node.type === "entry" && (node.kind === "resume" || node.kind === "invoice"))
  // Only a document that is all whole-page blocks has a known length.
  if (pages.length === 0 || pages.length !== blocks.length) return []
  const cover = (document.publishing as { coverPage?: { enabled?: boolean } }).coverPage?.enabled === true ? 1 : 0
  const expected = pages.length + cover
  if (pageCount <= expected) return []
  const kind = String(pages[0]!.kind)
  return [{
    code: "layout-page-overflow", severity: "warning",
    message: `The ${kind} prints on ${pageCount} pages, not ${expected}. Shorten it (fewer or shorter bullets, a shorter summary) or tighten the page (updatePublishing {margin: "compact"} or a smaller fontSize) until it fits.`,
    path: [String(pages[0]!.id ?? "")],
  }]
}

async function generatePngArtifact(
  document: UnderleafDocument,
  assets: readonly PreparedMediaAsset[],
  request: RenderRequest,
  fontDirectory: string,
  cacheDirectory: string | undefined,
  context?: OperationContext,
): Promise<GeneratedArtifact> {
  const ppi = assertPpi(request.ppi)
  const pages = requestedPages(request.pages)
  const geometry = printPageGeometry(document.publishing)
  assertPixelBudget([geometry.widthMm, geometry.heightMm], ppi, pages?.length)
  let rendered
  try {
    rendered = await renderWithTypst(document, assets, { fontDirectory, ...(cacheDirectory ? { cacheDirectory } : {}), format: "png", ppi, ...(pages ? { pages } : {}) }, context)
  } catch (error) {
    // A page past the end is the caller's mistake, not a failed render.
    if (error instanceof RuntimeError && /page \d+ does not exist/.test(error.message)) {
      throw new RuntimeError("INVALID_INPUT", `Requested PNG pages are outside the document. ${error.message.replace(/^.*?(page \d+)/, "The $1")}.`)
    }
    throw error
  }
  const rendererVersion = `${EXPORT_ENGINE_VERSION}; ${PRINT_ENGINE_VERSION}; ${rendered.engineVersion}`
  const diagnostics = [...rendered.diagnostics, ...pageSpillDiagnostics(document, rendered.pageCount)]
  if (rendered.pages.length === 1) {
    const page = rendered.pages[0]!
    return {
      fileName: `${filenameStem(document.title)}-page-${String(page.pageNumber).padStart(3, "0")}.png`,
      mimeType: MIME_BY_FORMAT.png,
      bytes: page.bytes,
      pageCount: rendered.pageCount,
      diagnostics,
      rendererVersion,
      fontCatalogVersion: FONT_CATALOG_VERSION,
      templateVersion: PRINT_ENGINE_VERSION,
    }
  }
  const files = rendered.pages.map((page) => ({
    path: `${filenameStem(document.title)}-page-${String(page.pageNumber).padStart(3, "0")}.png`,
    bytes: page.bytes,
  }))
  return {
    fileName: `${filenameStem(document.title)}-pages.zip`,
    mimeType: "application/zip",
    bytes: await createZip(files, "STORE"),
    pageCount: rendered.pageCount,
    diagnostics,
    rendererVersion,
    fontCatalogVersion: FONT_CATALOG_VERSION,
    templateVersion: PRINT_ENGINE_VERSION,
  }
}

function makeGeneratedArtifact(
  request: RenderRequest,
  document: UnderleafDocument,
  generated: GeneratedArtifact,
): RenderResult {
  return {
    artifact: {
      fileName: generated.fileName,
      mimeType: generated.mimeType,
      byteLength: generated.bytes.byteLength,
      sha256: digestBytes(generated.bytes),
      bytes: generated.bytes,
    },
    diagnostics: generated.diagnostics,
    ...(generated.pageCount === undefined ? {} : { pageCount: generated.pageCount }),
    provenance: {
      documentId: document.id,
      revision: request.capture.revision,
      rendererVersion: generated.rendererVersion,
      assets: request.capture.assets.map(({ nodeId, assetId, sha256 }) => ({ nodeId, assetId, sha256 })),
      ...(generated.fontCatalogVersion ? { fontCatalogVersion: generated.fontCatalogVersion } : {}),
      ...(generated.templateVersion ? { templateVersion: generated.templateVersion } : {}),
    },
  }
}

/** Runtime-neutral export port: the Typst engine for PDF and page images, the Underleaf serializers for the rest. */
export function createNodeRenderService(options: NodeRenderServiceOptions): NodeRenderService {
  if (!isAbsolute(options.fontDirectory)) {
    throw new RuntimeError("INVALID_INPUT", "fontDirectory must be an absolute path to the bundled font catalog.")
  }
  const compilerTimeoutMs = options.compilerTimeoutMs ?? 120_000
  if (!Number.isSafeInteger(compilerTimeoutMs) || compilerTimeoutMs < 1_000 || compilerTimeoutMs > 10 * 60_000) {
    throw new RuntimeError("INVALID_INPUT", "compilerTimeoutMs must be an integer from 1000 through 600000.")
  }
  let fontDirectoryCheck: Promise<void> | undefined
  const assertFontDirectory = (): Promise<void> => {
    if (!fontDirectoryCheck) {
      fontDirectoryCheck = stat(options.fontDirectory).then((info) => {
        if (!info.isDirectory()) throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The bundled font catalog path is not a directory.")
      }).catch((error: unknown) => {
        fontDirectoryCheck = undefined
        if (error instanceof RuntimeError) throw error
        throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The bundled font catalog is unavailable.", { cause: error })
      })
    }
    return fontDirectoryCheck
  }
  const mermaid = new HeadlessMermaidRenderer()

  return {
    async render(request: RenderRequest, context?: OperationContext): Promise<RenderResult> {
      try {
        const parsedOptions = parseRenderOptions(request.format, request.options)
        const document = await validateCapture(request, context)
        validateDocumentAssets(request.capture.assets, document.content)
        const renderAssets = await normalizeDocumentAssets(request.capture.assets, context)
        validateDocumentAssets(renderAssets, document.content)
        const stem = filenameStem(document.title)

        if (parsedOptions.format === "markdown") {
          const content = contentWithEmbeddedAssets(document.content, renderAssets)
          const text = underleafMarkdown.exportDocument(content, { frontMatter: parseFrontMatter(document.publishing.frontMatter), variables: document.variables })
          checkAbort(context?.signal)
          return makeGeneratedArtifact(request, document, {
            fileName: `${stem}.md`, mimeType: MIME_BY_FORMAT.markdown, bytes: UTF8.encode(text),
            diagnostics: [], rendererVersion: EXPORT_ENGINE_VERSION,
          })
        }

        if (parsedOptions.format === "latex") {
          const mediaAssets = await prepareMediaAssets({
            assets: renderAssets, content: document.content, publishing: document.publishing,
            fontDirectory: options.fontDirectory, fontFamily: resolveTheme(document.publishing).bodyFamily, mermaid, context,
          })
          // pdflatex reads PNG, JPEG and PDF; SVG, GIF and WebP become PNG as for DOCX.
          const latexAssets = await normalizeMediaAssetsForDocx(mediaAssets, context)
          const latex = await renderLatexZip(document, latexAssets)
          checkAbort(context?.signal)
          return makeGeneratedArtifact(request, document, {
            fileName: `${stem}-latex.zip`, mimeType: "application/zip", bytes: latex.bytes,
            diagnostics: latex.diagnostics, rendererVersion: `${EXPORT_ENGINE_VERSION}; latex/v1`,
          })
        }

        if (parsedOptions.format === "docx") {
          const mediaAssets = await prepareMediaAssets({
            assets: renderAssets,
            content: document.content,
            publishing: document.publishing,
            fontDirectory: options.fontDirectory,
            fontFamily: resolveTheme(document.publishing).bodyFamily,
            mermaid,
            context,
          })
          const docxOptions = parsedOptions.options
          const fontFamily = resolveFontFamily(docxOptions.fontFamily ?? resolveTheme(document.publishing).bodyFamily)
          const docxAssets = await normalizeMediaAssetsForDocx(mediaAssets, context)
          const content = contentWithEmbeddedAssets(document.content, docxAssets)
          const blob = await (await docxCodec()).export(content, {
            title: document.title,
            orientation: docxOptions.orientation,
            fontFamily,
            margin: docxOptions.margin ?? document.publishing.margin,
            variables: document.variables,
          })
          checkAbort(context?.signal)
          return makeGeneratedArtifact(request, document, {
            fileName: `${stem}.docx`, mimeType: DOCX_MIME_TYPE,
            bytes: new Uint8Array(await blob.arrayBuffer()), diagnostics: exportDiagnostics(document.content, "docx", renderAssets), rendererVersion: EXPORT_ENGINE_VERSION,
          })
        }

        const mediaAssets = await prepareMediaAssets({
          assets: renderAssets,
          content: document.content,
          publishing: document.publishing,
          fontDirectory: options.fontDirectory,
          fontFamily: resolveTheme(document.publishing).bodyFamily,
          mermaid,
          context,
          vectorFigures: true,
        })
        if (parsedOptions.format === "pdf") {
          await assertFontDirectory()
          const pdf = await renderWithTypst(document, mediaAssets, { fontDirectory: options.fontDirectory, ...(options.cacheDirectory ? { cacheDirectory: options.cacheDirectory } : {}), format: "pdf" }, context)
          return makeGeneratedArtifact(request, document, {
            fileName: `${stem}.pdf`, mimeType: PDF_MIME_TYPE, bytes: pdf.pdf!,
            pageCount: pdf.pageCount, diagnostics: [...pdf.diagnostics, ...pageSpillDiagnostics(document, pdf.pageCount)],
            rendererVersion: `${EXPORT_ENGINE_VERSION}; ${PRINT_ENGINE_VERSION}; ${pdf.engineVersion}`,
            fontCatalogVersion: FONT_CATALOG_VERSION, templateVersion: PRINT_ENGINE_VERSION,
          })
        }
        await assertFontDirectory()
        return makeGeneratedArtifact(request, document, await generatePngArtifact(
          document,
          mediaAssets,
          request,
          options.fontDirectory,
          options.cacheDirectory,
          context,
        ))
      } catch (error) {
        if (error instanceof RuntimeError) throw error
        if (context?.signal?.aborted) {
          throw new RuntimeError("CANCELLED", "Rendering was cancelled.", { cause: context.signal.reason })
        }
        const detail = error instanceof Error ? ` ${error.message}` : ""
        throw new RuntimeError("RENDER_FAILED", `Could not export the document as ${request.format}.${detail}`, { cause: error })
      }
    },
    async close(): Promise<void> {
      await mermaid.close()
    },
  }
}
