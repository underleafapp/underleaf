import type { Value } from "platejs"
import JSZip from "jszip"
import { createHash } from "node:crypto"
import { stat } from "node:fs/promises"
import { isAbsolute, join } from "node:path"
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
import { underleafMarkdown } from "@underleaf/document-export/headless-underleaf-markdown"
import { createHtmlCodec } from "@underleaf/document-export/html"
import { HEADLESS_STATIC_DOCX_EDITOR_KIT, HEADLESS_STATIC_EDITOR_KIT } from "@underleaf/document-export/headless-editor-kit"
import { RuntimeError, checkAbort } from "../errors"
import { normalizeDocumentAssets } from "../assets/normalize"
import { buildHtmlFontCss, buildPrintFontCss } from "./html-font-css"
import { renderPrintHtml } from "@underleaf/document-export/print"
import { renderEmailHtml, renderPublished } from "@underleaf/document-export/publish"
import { printPageGeometry } from "@underleaf/document-export/print/print-css"
import { renderPrintPdf, renderPrintPngs } from "./print-pdf"
import { HeadlessMermaidRenderer } from "./mermaid"
import { normalizeMediaAssetsForDocx, prepareMediaAssets, validateDocumentAssets, type PreparedMediaAsset } from "./media"
import { exportDiagnostics } from "./diagnostics"
import { renderLatexZip } from "./latex"
import { parseRenderOptions } from "./options"

const FONT_CATALOG_VERSION = `sha256:${createHash("sha256").update(JSON.stringify(FONT_CATALOG)).digest("hex")}`
const EXPORT_ENGINE_VERSION = "underleaf-document-export/v2"
const PRINT_ENGINE_VERSION = "underleaf-print/v1"
const PDF_MIME_TYPE = "application/pdf"
const DOCX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
const UTF8 = new TextEncoder()
const MIME_BY_FORMAT = {
  pdf: PDF_MIME_TYPE,
  png: "image/png",
  html: "text/html;charset=utf-8",
  web: "text/html;charset=utf-8",
  slides: "text/html;charset=utf-8",
  email: "text/html;charset=utf-8",
  markdown: "text/markdown;charset=utf-8",
  docx: DOCX_MIME_TYPE,
} as const

const headlessHtmlCodec = createHtmlCodec({ plugins: HEADLESS_STATIC_EDITOR_KIT })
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
  chromiumExecutablePath?: string
  cacheDirectory?: string // Downloaded browsers; omit to never download one.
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

function cloneDocumentWithFont(document: UnderleafDocument, fontFamily?: string): UnderleafDocument {
  if (!fontFamily) return document
  return { ...document, publishing: { ...document.publishing, fontFamily } }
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

/** The print HTML and the text column width every Chromium print path starts from. */
async function printRequest(document: UnderleafDocument, assets: readonly PreparedMediaAsset[], fontDirectory: string, timeoutMs: number) {
  const content = contentWithEmbeddedAssets(document.content, assets)
  const fontCss = await buildPrintFontCss(document, fontDirectory)
  const print = await renderPrintHtml({ title: document.title, content, publishing: document.publishing, variables: document.variables }, { fontCss })
  const { widthMm, marginMm } = printPageGeometry(document.publishing)
  return { html: print.html, contentWidthPx: ((widthMm - 2 * marginMm) * 96) / 25.4, timeoutMs }
}

/** Print HTML (the static block components plus the print stylesheet) → PDF through headless Chromium. */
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

async function printDocumentPdf(
  document: UnderleafDocument,
  assets: readonly PreparedMediaAsset[],
  fontDirectory: string,
  mermaid: HeadlessMermaidRenderer,
  timeoutMs: number,
  context?: OperationContext,
): Promise<{ bytes: Uint8Array; pageCount: number; diagnostics: readonly RenderResult["diagnostics"][number][]; rendererVersion: string }> {
  const browser = await mermaid.browser(context)
  const result = await renderPrintPdf(browser, await printRequest(document, assets, fontDirectory, timeoutMs), context)
  return {
    ...result,
    diagnostics: [...result.diagnostics, ...pageSpillDiagnostics(document, result.pageCount)],
    rendererVersion: `${EXPORT_ENGINE_VERSION}; ${PRINT_ENGINE_VERSION}; Chromium/${browser.version()}`,
  }
}

/** The same print HTML, wrapped for the web, a slide deck or an email body. */
async function publishDocument(
  kind: "web" | "slides" | "email",
  document: UnderleafDocument,
  assets: readonly PreparedMediaAsset[],
  fontDirectory: string,
  mermaid: HeadlessMermaidRenderer,
  description: string | undefined,
  context?: OperationContext,
) {
  const content = contentWithEmbeddedAssets(document.content, assets)
  const printable = { title: document.title, content, publishing: document.publishing, variables: document.variables }
  const options = { ...(description ? { description } : {}) }
  if (kind === "email") {
    const { prepareEmailBody } = await import("./email-body")
    return renderEmailHtml(printable, { ...options, prepareBody: async (page) => prepareEmailBody(await mermaid.browser(context), page.html, await buildPrintFontCss(document, fontDirectory)) })
  }
  const fontCss = await buildPrintFontCss(document, fontDirectory)
  return renderPublished(kind, printable, { ...options, fontCss })
}

async function generatePngArtifact(
  document: UnderleafDocument,
  assets: readonly PreparedMediaAsset[],
  request: RenderRequest,
  fontDirectory: string,
  mermaid: HeadlessMermaidRenderer,
  timeoutMs: number,
  context?: OperationContext,
): Promise<GeneratedArtifact> {
  const browser = await mermaid.browser(context)
  const rasterized = await renderPrintPngs(browser, {
    ...await printRequest(document, assets, fontDirectory, timeoutMs),
    pageSizeMm: [printPageGeometry(document.publishing).widthMm, printPageGeometry(document.publishing).heightMm],
    ...(request.pages ? { pages: request.pages } : {}),
    ...(request.ppi === undefined ? {} : { ppi: request.ppi }),
  }, context)
  const rendererVersion = `${EXPORT_ENGINE_VERSION}; ${PRINT_ENGINE_VERSION}; Chromium/${browser.version()}`
  if (rasterized.pages.length === 1) {
    const page = rasterized.pages[0]
    return {
      fileName: `${filenameStem(document.title)}-page-${String(page.pageNumber).padStart(3, "0")}.png`,
      mimeType: MIME_BY_FORMAT.png,
      bytes: page.bytes,
      pageCount: rasterized.pageCount,
      diagnostics: rasterized.diagnostics,
      rendererVersion,
      fontCatalogVersion: FONT_CATALOG_VERSION,
      templateVersion: PRINT_ENGINE_VERSION,
    }
  }
  const pages = rasterized.pages.map((page) => ({
    path: `${filenameStem(document.title)}-page-${String(page.pageNumber).padStart(3, "0")}.png`,
    bytes: page.bytes,
  }))
  return {
    fileName: `${filenameStem(document.title)}-pages.zip`,
    mimeType: "application/zip",
    bytes: await createZip(pages, "STORE"),
    pageCount: rasterized.pageCount,
    diagnostics: rasterized.diagnostics,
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

/** Runtime-neutral export port backed by the Underleaf serializers and headless Chromium printing. */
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
  const cache = options.cacheDirectory ? { browsersDirectory: join(options.cacheDirectory, "browsers") } : {}
  const mermaid = new HeadlessMermaidRenderer({ ...(options.chromiumExecutablePath ? { executablePath: options.chromiumExecutablePath } : {}), ...cache })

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
            fontDirectory: options.fontDirectory, fontFamily: resolveFontFamily(document.publishing.fontFamily), mermaid, context,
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

        if (parsedOptions.format === "html" || parsedOptions.format === "docx") {
          const exportOptions = parsedOptions
          const mediaAssets = await prepareMediaAssets({
            assets: renderAssets,
            content: document.content,
            publishing: document.publishing,
            fontDirectory: options.fontDirectory,
            fontFamily: resolveFontFamily(document.publishing.fontFamily),
            mermaid,
            context,
          })
          const fontFamily = resolveFontFamily(exportOptions.options.fontFamily ?? document.publishing.fontFamily)
          const htmlDocument = cloneDocumentWithFont(document, fontFamily)
          if (exportOptions.format === "html") {
            const content = contentWithEmbeddedAssets(document.content, mediaAssets)
            const body = await headlessHtmlCodec.plateToHtml(content, { variables: document.variables })
            await assertFontDirectory()
            const fontCss = await buildHtmlFontCss(htmlDocument, options.fontDirectory)
            const html = headlessHtmlCodec.wrapHtmlDocument(body, { title: document.title, fontFamily, fontCss })
            checkAbort(context?.signal)
            return makeGeneratedArtifact(request, document, {
              fileName: `${stem}.html`, mimeType: MIME_BY_FORMAT.html, bytes: UTF8.encode(html),
              diagnostics: exportDiagnostics(document.content, "html", renderAssets), rendererVersion: EXPORT_ENGINE_VERSION, fontCatalogVersion: FONT_CATALOG_VERSION,
            })
          }
          const docxOptions = exportOptions.options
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
          fontFamily: resolveFontFamily(document.publishing.fontFamily),
          mermaid,
          context,
          vectorFigures: true,
        })
        if (parsedOptions.format === "web" || parsedOptions.format === "slides" || parsedOptions.format === "email") {
          await assertFontDirectory()
          const published = await publishDocument(parsedOptions.format, document, mediaAssets, options.fontDirectory, mermaid, parsedOptions.options.description, context)
          checkAbort(context?.signal)
          return makeGeneratedArtifact(request, document, {
            fileName: `${stem}${parsedOptions.format === "web" ? "" : `-${parsedOptions.format}`}.html`, mimeType: MIME_BY_FORMAT[parsedOptions.format], bytes: UTF8.encode(published.html),
            diagnostics: published.notes.map((note) => ({ code: note.code, severity: "info" as const, message: note.message })),
            rendererVersion: `${EXPORT_ENGINE_VERSION}; ${PRINT_ENGINE_VERSION}`, fontCatalogVersion: FONT_CATALOG_VERSION, templateVersion: PRINT_ENGINE_VERSION,
          })
        }
        if (parsedOptions.format === "pdf") {
          await assertFontDirectory()
          const pdf = await printDocumentPdf(document, mediaAssets, options.fontDirectory, mermaid, compilerTimeoutMs, context)
          return makeGeneratedArtifact(request, document, {
            fileName: `${stem}.pdf`, mimeType: PDF_MIME_TYPE, bytes: pdf.bytes,
            pageCount: pdf.pageCount, diagnostics: pdf.diagnostics,
            rendererVersion: pdf.rendererVersion,
            fontCatalogVersion: FONT_CATALOG_VERSION, templateVersion: PRINT_ENGINE_VERSION,
          })
        }
        await assertFontDirectory()
        return makeGeneratedArtifact(request, document, await generatePngArtifact(
          document,
          mediaAssets,
          request,
          options.fontDirectory,
          mermaid,
          compilerTimeoutMs,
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
