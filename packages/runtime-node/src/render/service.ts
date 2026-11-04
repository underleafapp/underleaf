import type { Value } from "platejs"
import JSZip from "jszip"
import { createHash } from "node:crypto"
import { mkdtemp, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { isAbsolute, join } from "node:path"
import type {
  OperationContext,
  RenderRequest,
  RenderResult,
  RenderService,
} from "@underleaf/application-core/render"
import { documentRevision } from "@underleaf/document-core/digest"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import { FONT_CATALOG, resolveFontFamily } from "@underleaf/document-export/fonts"
import { plateToMarkdown } from "@underleaf/document-export/headless-markdown"
import { createHtmlCodec } from "@underleaf/document-export/html"
import { HEADLESS_STATIC_DOCX_EDITOR_KIT, HEADLESS_STATIC_EDITOR_KIT } from "@underleaf/document-export/headless-editor-kit"
import { plateToTypst, type TypstDiagnostic } from "@underleaf/document-export/typst"
import { LAYOUT_PROBE_SELECTOR, layoutProbeDiagnostics } from "@underleaf/document-export/typst/layout-probes"
import { RuntimeError, checkAbort } from "../errors"
import { normalizeDocumentAssets } from "../assets/normalize"
import { compileTypstInWorker, type NativeCompilerDiagnostic } from "./compiler"
import { buildHtmlFontCss } from "./html-font-css"
import { HeadlessMermaidRenderer } from "./mermaid"
import { normalizeMediaAssetsForDocx, prepareMediaAssets, validateDocumentAssets, type PreparedMediaAsset } from "./media"
import { exportDiagnostics } from "./diagnostics"
import {
  parseRenderOptions,
  type PdfRenderOptions,
} from "./options"

const FONT_CATALOG_VERSION = `sha256:${createHash("sha256").update(JSON.stringify(FONT_CATALOG)).digest("hex")}`
const EXPORT_ENGINE_VERSION = "underleaf-document-export/v2"
const TYPST_ENGINE_VERSION = "typst.ts/0.7.0; Typst/0.14.2"
const PDFJS_ENGINE_VERSION = "PDF.js/5.4.296"
const TYPST_TEMPLATE_VERSION = "underleaf-typst-template/v2"
const PDF_MIME_TYPE = "application/pdf"
const DOCX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
const UTF8 = new TextEncoder()
const MIME_BY_FORMAT = {
  pdf: PDF_MIME_TYPE,
  png: "image/png",
  typst: "text/plain;charset=utf-8",
  html: "text/html;charset=utf-8",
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
  mermaidTimeoutMs?: number
  chromiumExecutablePath?: string
  cacheDirectory?: string // Downloaded browsers and rendered diagrams; omit to cache nothing and never download.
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

function mapTypstDiagnostic(diagnostic: TypstDiagnostic): RenderResult["diagnostics"][number] {
  const phase = diagnostic.phase ?? "serialization"
  return {
    code: diagnostic.code ?? `typst-${phase}`,
    severity: diagnostic.severity,
    message: diagnostic.message,
    ...(diagnostic.blockId ? { path: [diagnostic.blockId] } : {}),
  }
}

function mapCompilerDiagnostic(diagnostic: NativeCompilerDiagnostic): RenderResult["diagnostics"][number] {
  return {
    code: `typst-${diagnostic.severity}`,
    severity: diagnostic.severity,
    message: diagnostic.message,
  }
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

function mapAssetsForTypst(assets: readonly PreparedMediaAsset[]): Map<string, { id: string; ext: string }> {
  return new Map(assets.map((asset) => [asset.nodeId, { id: asset.assetId, ext: asset.extension }]))
}

function compilerAssets(assets: readonly PreparedMediaAsset[], workspace: string) {
  return assets.map((asset) => ({
    path: join(workspace, "images", `${asset.assetId}.${asset.extension}`),
    bytes: asset.bytes,
  }))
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

function assertTargetMatchesDocument(request: RenderRequest, document: UnderleafDocument): void {
  if ((request.target.kind === "cloud" || request.target.kind === "live") && request.target.documentId !== document.id) {
    throw new RuntimeError("WRONG_TARGET", "The captured document id does not match the selected target.")
  }
}

async function validateCapture(request: RenderRequest, context?: OperationContext): Promise<UnderleafDocument> {
  checkAbort(context?.signal)
  const parsed = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(request.capture.document)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw new RuntimeError("DOCUMENT_INVALID", `The captured V2 document is invalid${issue ? `: ${issue.message}` : "."}`)
  }
  assertTargetMatchesDocument(request, parsed.data)
  const actualRevision = await documentRevision(parsed.data)
  if (actualRevision !== request.capture.revision) {
    throw new RuntimeError("STALE_REVISION", "The document capture does not match its declared revision.")
  }
  return parsed.data
}

function serializerDiagnostics(diagnostics: readonly TypstDiagnostic[]) {
  return diagnostics.map(mapTypstDiagnostic)
}

async function generateTypstSource(
  document: UnderleafDocument,
  assets: readonly PreparedMediaAsset[],
  stem: string,
  context?: OperationContext,
): Promise<GeneratedArtifact> {
  checkAbort(context?.signal)
  const serialized = plateToTypst(document.content as Value, {
    title: document.title,
    publishing: document.publishing,
    variables: document.variables,
    assets: mapAssetsForTypst(assets),
  })
  const diagnostics = serializerDiagnostics(serialized.diagnostics)
  const sourceBytes = UTF8.encode(serialized.source)
  if (assets.length === 0) {
    return {
      fileName: `${stem}.typ`,
      mimeType: MIME_BY_FORMAT.typst,
      bytes: sourceBytes,
      diagnostics,
      rendererVersion: EXPORT_ENGINE_VERSION,
      fontCatalogVersion: FONT_CATALOG_VERSION,
      templateVersion: TYPST_TEMPLATE_VERSION,
    }
  }
  const entries = [
    { path: "document.typ", bytes: sourceBytes },
    ...assets.map((asset) => ({ path: `images/${asset.assetId}.${asset.extension}`, bytes: asset.bytes })),
  ]
  return {
    fileName: `${stem}-typst.zip`,
    mimeType: "application/zip",
    bytes: await createZip(entries),
    diagnostics: [
      ...diagnostics,
      { code: "typst-assets-packaged", severity: "info", message: "Typst source and referenced media are packaged together." },
    ],
    rendererVersion: EXPORT_ENGINE_VERSION,
    fontCatalogVersion: FONT_CATALOG_VERSION,
    templateVersion: TYPST_TEMPLATE_VERSION,
  }
}

async function compileDocumentPdf(
  document: UnderleafDocument,
  assets: readonly PreparedMediaAsset[],
  options: PdfRenderOptions,
  fontDirectory: string,
  timeoutMs: number,
  context?: OperationContext,
): Promise<{ bytes: Uint8Array; pageCount: number; diagnostics: readonly RenderResult["diagnostics"][number][] }> {
  const serialized = plateToTypst(document.content as Value, {
    title: document.title,
    publishing: document.publishing,
    variables: document.variables,
    assets: mapAssetsForTypst(assets),
  })
  const workspace = await mkdtemp(join(tmpdir(), "underleaf-typst-"))
  try {
    const result = await compileTypstInWorker({
      workspace,
      fontDirectory,
      mainFilePath: join(workspace, "document.typ"),
      source: serialized.source,
      assets: compilerAssets(assets, workspace),
      ...options,
      probeSelector: LAYOUT_PROBE_SELECTOR,
    }, context, timeoutMs)
    return {
      bytes: result.bytes,
      pageCount: result.pageCount,
      diagnostics: [
        ...serializerDiagnostics(serialized.diagnostics),
        ...result.diagnostics.map(mapCompilerDiagnostic),
        // Layout probes turn "inspect the PNG" into structured, block-scoped warnings.
        ...serializerDiagnostics(layoutProbeDiagnostics(result.probes ?? [])),
      ],
    }
  } finally {
    await rm(workspace, { recursive: true, force: true })
  }
}

async function generatePngArtifact(
  document: UnderleafDocument,
  assets: readonly PreparedMediaAsset[],
  request: RenderRequest,
  options: PdfRenderOptions,
  fontDirectory: string,
  timeoutMs: number,
  context?: OperationContext,
): Promise<GeneratedArtifact> {
  const pdf = await compileDocumentPdf(document, assets, options, fontDirectory, timeoutMs, context)
  const { rasterizePdfPages } = await import("./rasterize-pdf")
  const rasterized = await rasterizePdfPages(pdf.bytes, request.pages, request.ppi, context)
  if (rasterized.pages.length === 1) {
    const page = rasterized.pages[0]
    return {
      fileName: `${filenameStem(document.title)}-page-${String(page.pageNumber).padStart(3, "0")}.png`,
      mimeType: MIME_BY_FORMAT.png,
      bytes: page.bytes,
      pageCount: rasterized.pageCount,
      diagnostics: pdf.diagnostics,
      rendererVersion: `${EXPORT_ENGINE_VERSION}; ${TYPST_ENGINE_VERSION}; ${PDFJS_ENGINE_VERSION}`,
      fontCatalogVersion: FONT_CATALOG_VERSION,
      templateVersion: TYPST_TEMPLATE_VERSION,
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
    diagnostics: pdf.diagnostics,
    rendererVersion: `${EXPORT_ENGINE_VERSION}; ${TYPST_ENGINE_VERSION}; ${PDFJS_ENGINE_VERSION}`,
    fontCatalogVersion: FONT_CATALOG_VERSION,
    templateVersion: TYPST_TEMPLATE_VERSION,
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

/** Runtime-neutral export port backed by the existing Underleaf serializers and a native Typst compiler. */
export function createNodeRenderService(options: NodeRenderServiceOptions): NodeRenderService {
  if (!isAbsolute(options.fontDirectory)) {
    throw new RuntimeError("INVALID_INPUT", "fontDirectory must be an absolute path to the bundled font catalog.")
  }
  const compilerTimeoutMs = options.compilerTimeoutMs ?? 120_000
  if (!Number.isSafeInteger(compilerTimeoutMs) || compilerTimeoutMs < 1_000 || compilerTimeoutMs > 10 * 60_000) {
    throw new RuntimeError("INVALID_INPUT", "compilerTimeoutMs must be an integer from 1000 through 600000.")
  }
  const mermaidTimeoutMs = options.mermaidTimeoutMs ?? 30_000
  if (!Number.isSafeInteger(mermaidTimeoutMs) || mermaidTimeoutMs < 1_000 || mermaidTimeoutMs > 10 * 60_000) {
    throw new RuntimeError("INVALID_INPUT", "mermaidTimeoutMs must be an integer from 1000 through 600000.")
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
  const cache = options.cacheDirectory ? { browsersDirectory: join(options.cacheDirectory, "browsers"), cacheDirectory: join(options.cacheDirectory, "mermaid") } : {}
  const mermaid = new HeadlessMermaidRenderer({ ...(options.chromiumExecutablePath ? { executablePath: options.chromiumExecutablePath } : {}), ...cache, timeoutMs: mermaidTimeoutMs })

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
          const text = plateToMarkdown(content, { variables: document.variables })
          checkAbort(context?.signal)
          return makeGeneratedArtifact(request, document, {
            fileName: `${stem}.md`, mimeType: MIME_BY_FORMAT.markdown, bytes: UTF8.encode(text),
            diagnostics: [], rendererVersion: EXPORT_ENGINE_VERSION,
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

        if (parsedOptions.format === "typst") {
          const mediaAssets = await prepareMediaAssets({
            assets: renderAssets,
            content: document.content,
            publishing: document.publishing,
            fontDirectory: options.fontDirectory,
            fontFamily: resolveFontFamily(document.publishing.fontFamily),
            mermaid,
            context,
          })
          return makeGeneratedArtifact(request, document, await generateTypstSource(document, mediaAssets, stem, context))
        }
        const mediaAssets = await prepareMediaAssets({
          assets: renderAssets,
          content: document.content,
          publishing: document.publishing,
          fontDirectory: options.fontDirectory,
          fontFamily: resolveFontFamily(document.publishing.fontFamily),
          mermaid,
          context,
        })
        if (parsedOptions.format === "pdf") {
          await assertFontDirectory()
          const pdf = await compileDocumentPdf(document, mediaAssets, parsedOptions.options, options.fontDirectory, compilerTimeoutMs, context)
          return makeGeneratedArtifact(request, document, {
            fileName: `${stem}.pdf`, mimeType: PDF_MIME_TYPE, bytes: pdf.bytes,
            pageCount: pdf.pageCount, diagnostics: pdf.diagnostics,
            rendererVersion: `${EXPORT_ENGINE_VERSION}; ${TYPST_ENGINE_VERSION}`,
            fontCatalogVersion: FONT_CATALOG_VERSION, templateVersion: TYPST_TEMPLATE_VERSION,
          })
        }
        await assertFontDirectory()
        return makeGeneratedArtifact(request, document, await generatePngArtifact(
          document,
          mediaAssets,
          request,
          parsedOptions.options,
          options.fontDirectory,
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
