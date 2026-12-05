import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import type { OperationContext, RenderResult } from "@underleaf/application-core/render"
import type { UnderleafDocument } from "@underleaf/document-core/schema"
import { chartFigures } from "@underleaf/document-export/typst-figures"
import { RuntimeError, checkAbort } from "../errors"
import { standaloneTypstAddon } from "../standalone"
import type { PreparedMediaAsset } from "./media"

/**
 * The Typst layout engine (`crates/underleaf-typst`, loaded as the Node addon
 * built from `crates/underleaf-typst-node`). It turns a document into a PDF or
 * page images in-process: no browser.
 */

interface AddonOutput {
  pdf: Buffer | null
  pages: { pageNumber: number; png: Buffer; width: number; height: number }[]
  pageCount: number
  diagnostics: string
}

interface Addon {
  render(request: string, options: { fontDir: string; format: "pdf" | "png"; pages?: number[]; ppi?: number }): Promise<AddonOutput>
  engineVersion(): string
}

export const ADDON_ENV = "UNDERLEAF_TYPST_ADDON"

const LIBRARY = process.platform === "win32" ? "underleaf_typst_node.dll" : process.platform === "darwin" ? "libunderleaf_typst_node.dylib" : "libunderleaf_typst_node.so"

/** Where the addon is: the env override, the standalone binary's extracted copy, the Node release's copy, or a Cargo build in this checkout. */
async function addonPath(cacheDirectory: string | undefined): Promise<string> {
  const override = process.env[ADDON_ENV]
  if (override) return override
  const extracted = cacheDirectory ? await standaloneTypstAddon(cacheDirectory) : undefined
  if (extracted) return extracted
  const here = path.dirname(fileURLToPath(import.meta.url))
  // The Node release keeps it beside the bundled main.js.
  const packaged = path.join(here, "native", "underleaf-typst.node")
  if (existsSync(packaged)) return packaged
  const repo = path.resolve(here, "../../../..")
  for (const profile of ["release", "debug"]) {
    const candidate = path.join(repo, "target", profile, LIBRARY)
    if (existsSync(candidate)) return candidate
  }
  throw new RuntimeError(
    "CAPABILITY_UNAVAILABLE",
    `The Typst engine is not built. Run \`bun run build:typst\` (or set ${ADDON_ENV} to the addon).`,
  )
}

const loaded = new Map<string, Addon>()

export async function loadTypstEngine(cacheDirectory?: string): Promise<Addon> {
  const file = await addonPath(cacheDirectory)
  const cached = loaded.get(file)
  if (cached) return cached
  try {
    const module = { exports: {} as Addon }
    // process.dlopen takes any file name, so a Cargo build loads without renaming it to .node.
    process.dlopen(module, file)
    loaded.set(file, module.exports)
    return module.exports
  } catch (error) {
    throw new RuntimeError("CAPABILITY_UNAVAILABLE", `The Typst engine could not be loaded from ${file}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
}

function dataUrl(asset: Pick<PreparedMediaAsset, "mimeType" | "bytes">): string {
  return `data:${asset.mimeType};base64,${Buffer.from(asset.bytes).toString("base64")}`
}

/** The engine's request: images inlined as data URLs; diagrams, drawings, charts and graphs as figures. */
export function typstRequest(document: UnderleafDocument, assets: readonly PreparedMediaAsset[]): string {
  const images = new Map<string, string>()
  const figures: Record<string, string> = {}
  const types = new Map<string, string>()
  const index = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(index); return }
    if (!value || typeof value !== "object") return
    const node = value as Record<string, unknown>
    if (typeof node.id === "string" && typeof node.type === "string") types.set(node.id, node.type)
    if (Array.isArray(node.children)) index(node.children)
  }
  index(document.content)
  for (const asset of assets) {
    if (types.get(asset.nodeId) === "img") images.set(asset.nodeId, dataUrl(asset))
    else figures[asset.nodeId] = asset.mimeType === "image/svg+xml" ? Buffer.from(asset.bytes).toString("utf8") : dataUrl(asset)
  }
  Object.assign(figures, chartFigures(document.content, document.publishing))
  const withImages = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(withImages)
    if (!value || typeof value !== "object") return value
    const node = value as Record<string, unknown>
    const url = node.type === "img" && typeof node.id === "string" ? images.get(node.id) : undefined
    return { ...node, ...(url ? { url } : {}), ...(Array.isArray(node.children) ? { children: node.children.map(withImages) } : {}) }
  }
  return JSON.stringify({
    document: { title: document.title, content: withImages(document.content), publishing: document.publishing, variables: document.variables },
    figures,
  })
}

type Diagnostic = RenderResult["diagnostics"][number]

function diagnosticsOf(json: string): Diagnostic[] {
  const parsed = JSON.parse(json) as { code: string; severity: string; message: string; node_id?: string }[]
  return parsed.map((item) => ({
    code: item.code,
    severity: item.severity === "error" ? "error" : item.severity === "info" ? "info" : "warning",
    message: item.message,
    ...(item.node_id ? { path: [item.node_id] } : {}),
  }) as Diagnostic)
}

export interface TypstRenderOptions {
  fontDirectory: string
  cacheDirectory?: string
  format: "pdf" | "png"
  pages?: readonly number[]
  ppi?: number
}

export interface TypstRendered {
  pdf?: Uint8Array
  pages: { pageNumber: number; bytes: Uint8Array; width: number; height: number }[]
  pageCount: number
  diagnostics: Diagnostic[]
  engineVersion: string
}

export async function renderWithTypst(
  document: UnderleafDocument,
  assets: readonly PreparedMediaAsset[],
  options: TypstRenderOptions,
  context?: OperationContext,
): Promise<TypstRendered> {
  const engine = await loadTypstEngine(options.cacheDirectory)
  checkAbort(context?.signal)
  let output: AddonOutput
  try {
    output = await engine.render(typstRequest(document, assets), {
      fontDir: options.fontDirectory,
      format: options.format,
      ...(options.pages ? { pages: [...options.pages] } : {}),
      ...(options.ppi === undefined ? {} : { ppi: options.ppi }),
    })
  } catch (error) {
    throw new RuntimeError("RENDER_FAILED", `Typst could not lay out this document: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
  checkAbort(context?.signal)
  return {
    ...(output.pdf ? { pdf: new Uint8Array(output.pdf) } : {}),
    pages: output.pages.map((page) => ({ pageNumber: page.pageNumber, bytes: new Uint8Array(page.png), width: page.width, height: page.height })),
    pageCount: output.pageCount,
    diagnostics: diagnosticsOf(output.diagnostics),
    engineVersion: engine.engineVersion(),
  }
}
