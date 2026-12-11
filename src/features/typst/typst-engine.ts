import { parsePageCarets, type PageCarets } from "./typst-carets"
import type { Value } from "platejs"
import type { PublishingSettings } from "@underleaf/document-core/schema"
import { chartFigures } from "@underleaf/document-export/typst-figures"
import { isTransientEditorNode, stripTransientEditorNodes } from "@/editor/document/document-persistence-utils"
import { resolvePlateMedia } from "@/editor/export/media/media"
import { resolveImageFile } from "@/editor/export/media/media-fetch"
import { useDocumentStore } from "@/editor/document/store"
import { desktopPaths } from "@/features/desktop-editor/desktop-session"
import { DeltaTracker } from "@/features/desktop-editor/document-delta"
import { desktopApp, type FastPageEvent } from "@/lib/desktop-app"
import type { EngineAssets, EngineBlock, PageMap, PageMapDelta } from "./protocol"

/**
 * The page's side of the Typst worker (`typst.worker.ts`): one worker for the
 * tab, started on first use. Layouts are fire-and-forget and the newest wins;
 * PDFs and page images are awaited.
 *
 * Images and figures travel apart from the document: an image is sent once
 * as bytes and the document refers to it by a short key, and figures (charts,
 * diagrams, drawings) are sent again only when their node changes. Plate keeps
 * an unchanged node the same object across edits, so "changed" is a reference
 * check, never a deep compare.
 */

export interface EngineDocument {
  title: string
  content: Value
  publishing: Partial<PublishingSettings>
  variables: readonly unknown[]
}

export interface LayoutResult {
  seq: number
  map: PageMap
  ms: number
}

type LayoutListener = (result: LayoutResult) => void

/** The edited paragraph's page, drawn before the full layout (`page` is 1-based): laid over the page's last drawing, the band is the new page. */
export interface FastPage {
  page: number
  /** The band of the page that changed, in points from its top edge, as SVG. */
  band: { top: number; height: number; svg: string }
  carets: PageCarets
}

/** A fast page, then (`hash`) word that the full layout drew that page the same. */
export type FastPageListener = (event: { kind: "page"; page: FastPage } | { kind: "same"; page: number; hash: string }) => void

const MEDIA_TYPES = new Set(["img", "mermaid", "drawing"])
const CHART_TYPES = new Set(["barchart", "plot", "terminal"])

/** The key an image node's bytes are sent under. */
const imageKey = (id: string) => `ul-img:${id}`

function collect(value: readonly unknown[], types: ReadonlySet<string>, into: unknown[] = []): unknown[] {
  for (const child of value) {
    if (!child || typeof child !== "object") continue
    const node = child as { type?: unknown; children?: unknown }
    if (typeof node.type === "string" && types.has(node.type)) into.push(node)
    if (Array.isArray(node.children)) collect(node.children, types, into)
  }
  return into
}

/**
 * `collect` over a document's top-level blocks, remembering each block's answer.
 * Plate keeps an unchanged block the same object across edits, so a keystroke
 * walks only the block that changed instead of the whole document.
 */
const collected = new WeakMap<ReadonlySet<string>, WeakMap<object, unknown[]>>()
function collectCached(value: readonly unknown[], types: ReadonlySet<string>): unknown[] {
  let cache = collected.get(types)
  if (!cache) collected.set(types, (cache = new WeakMap()))
  const found: unknown[] = []
  for (const child of value) {
    if (!child || typeof child !== "object") continue
    let list = cache.get(child)
    if (!list) cache.set(child, (list = collect([child], types)))
    for (const node of list) found.push(node)
  }
  return found
}

function sameList(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index])
}

function imageUrls(_key: string, value: unknown): unknown {
  if (value && typeof value === "object" && (value as { type?: unknown }).type === "img") {
    const node = value as { id?: unknown }
    if (typeof node.id === "string") return { ...value, url: imageKey(node.id) }
  }
  return value
}

const nodeJson = new WeakMap<object, string>()

/** One top-level block as the engine reads it; unchanged blocks are serialised once. */
function blockJson(node: unknown): string {
  if (!node || typeof node !== "object") return JSON.stringify(node) ?? "null"
  let json = nodeJson.get(node)
  if (json === undefined) {
    json = JSON.stringify(stripTransientEditorNodes(node), imageUrls)
    nodeJson.set(node, json)
  }
  return json
}

/**
 * The document as the engine reads it, with images pointing at their keys.
 * Serialising a whole document on every keystroke cost more than the layout;
 * the blocks that did not change reuse their text from the last call.
 */
export function engineDocumentJson(document: EngineDocument): string {
  const blocks = document.content.filter((node) => !isTransientEditorNode(node)).map(blockJson)
  const field = (key: string, value: unknown) => {
    const json = JSON.stringify(value)
    return json === undefined ? [] : [`${JSON.stringify(key)}:${json}`]
  }
  return `{${[...field("title", document.title), `"content":[${blocks.join(",")}]`, ...field("publishing", document.publishing), ...field("variables", document.variables)].join(",")}}`
}

function blobBytes(file: Blob): Promise<Uint8Array> {
  return file.arrayBuffer().then((buffer) => new Uint8Array(buffer))
}

export function applyPageMapResponse(prev: PageMap | undefined, payload: PageMap | PageMapDelta): PageMap {
  if (!("updated" in payload)) {
    for (const block of payload.blocks) block.lines ??= []
    return payload
  }
  for (const block of payload.updated) block.lines ??= []
  if (payload.reset || !prev) {
    return {
      pageCount: payload.pageCount,
      pageWidth: payload.pageWidth,
      pageHeight: payload.pageHeight,
      blocks: payload.updated,
      diagnostics: [],
      pages: payload.pages,
    }
  }
  const byId = new Map<string, EngineBlock>()
  for (const block of prev.blocks) byId.set(block.id, block)
  if (payload.removed) {
    for (const id of payload.removed) byId.delete(id)
  }
  for (const block of payload.updated) byId.set(block.id, block)
  const blocks: EngineBlock[] = []
  if (payload.order) {
    for (const id of payload.order) {
      const block = byId.get(id)
      if (block) blocks.push(block)
    }
  } else {
    for (const prevBlock of prev.blocks) {
      const block = byId.get(prevBlock.id)
      if (block) blocks.push(block)
    }
  }
  return {
    pageCount: payload.pageCount,
    pageWidth: payload.pageWidth,
    pageHeight: payload.pageHeight,
    blocks,
    diagnostics: prev.diagnostics ?? [],
    pages: payload.pages ?? prev.pages,
  }
}

export class TypstEngine {
  private seq = 0
  private readonly listeners = new Set<LayoutListener>()
  private readonly fastListeners = new Set<FastPageListener>()
  private failed: string | undefined
  /** What the engine holds. */
  private mediaNodes: unknown[] = []
  private chartNodes: unknown[] = []
  private publishing: unknown
  private readonly sentFigures = new Map<string, string>()
  private readonly sentImages = new Set<string>()
  private mediaSync: AbortController | undefined
  private latest: EngineDocument | undefined
  private lastPageMap: PageMap | undefined
  /** Calls into the app run one after another, in the order they were made. */
  private chain: Promise<unknown> = Promise.resolve()
  private layoutRunning = false
  private layoutWaiting: { seq: number; document?: string; raw?: EngineDocument } | undefined
  private readonly deltaTracker = new DeltaTracker()

  constructor() {
    if (!desktopApp()?.typst) this.failed = "The layout engine is part of the Underleaf app."
  }

  /** Whether the engine is missing (the editor is open outside the app); the page view then lays out on its own. */
  get unavailable(): string | undefined {
    return this.failed
  }

  private native() {
    const typst = desktopApp()?.typst
    if (!typst) throw new Error(this.failed ?? "The layout engine is part of the Underleaf app.")
    return typst
  }

  /** Runs `job` after everything queued before it. */
  private queue<T>(job: () => Promise<T>): Promise<T> {
    const next = this.chain.then(job, job)
    this.chain = next.catch(() => undefined)
    return next
  }

  /** One layout at a time; one that arrives while another runs replaces any still waiting, so the page only catches up to the newest text. */
  private requestLayout(seq: number, document: string) {
    this.layoutWaiting = { seq, document }
    if (!this.layoutRunning) void this.drainLayouts()
  }

  private requestDeltaLayout(seq: number, raw: EngineDocument) {
    this.layoutWaiting = { seq, raw }
    if (!this.layoutRunning) void this.drainLayouts()
  }

  private desktopDocumentPath(): string | undefined {
    const id = useDocumentStore.getState().id
    return id ? desktopPaths.get(id) : undefined
  }

  private async syncTransientImages(nodes: unknown[]) {
    const entries: Array<{ url: string; rec: Record<string, unknown> }> = []
    const stack: unknown[] = [...nodes]
    while (stack.length > 0) {
      const node = stack.pop()
      if (!node || typeof node !== "object") continue
      const rec = node as Record<string, unknown>
      if (rec.type === "img") {
        const url = typeof rec.url === "string" ? rec.url : typeof rec.imageUrl === "string" ? rec.imageUrl : ""
        if ((url.startsWith("blob:") || url.startsWith("/api/")) && !this.sentImages.has(url)) {
          entries.push({ url, rec })
        }
      }
      if (Array.isArray(rec.children)) stack.push(...rec.children)
    }
    if (entries.length === 0) return
    await Promise.all(entries.map(async ({ url, rec }) => {
      try {
        const file = await resolveImageFile(rec)
        if (!file) return
        const bytes = new Uint8Array(await file.arrayBuffer())
        this.sentImages.add(url)
        await this.queue(() => this.native().setImage(url, bytes))
      } catch {
        // Missing transient image falls back to placeholder in Typst.
      }
    }))
  }

  private async runDeltaLayout(doc: EngineDocument): Promise<string> {
    const native = this.native()
    const documentPath = this.desktopDocumentPath()
    const { delta, changedNodes } = this.deltaTracker.compute(doc, { documentPath })
    await this.syncTransientImages(changedNodes)
    try {
      return await this.queue(() => native.layoutDelta!(delta, this.onFast))
    } catch (error) {
      if (!String(error).includes("RESET_REQUIRED")) {
        this.deltaTracker.invalidate()
        this.lastPageMap = undefined
        throw error
      }
      this.deltaTracker.invalidate()
      this.lastPageMap = undefined
      const full = this.deltaTracker.compute(doc, { documentPath, forceReset: true })
      await this.syncTransientImages(full.changedNodes)
      return await this.queue(() => native.layoutDelta!(full.delta))
    }
  }

  private async drainLayouts() {
    this.layoutRunning = true
    try {
      while (this.layoutWaiting) {
        const next = this.layoutWaiting
        this.layoutWaiting = undefined
        const started = performance.now()
        try {
          // Behind any asset calls already made, so a layout never runs ahead of its images.
          const rawJson = next.raw !== undefined
            ? await this.runDeltaLayout(next.raw)
            : await this.queue(() => this.native().layout(next.document!))
          const parsed = JSON.parse(rawJson) as PageMap | PageMapDelta
          const map = applyPageMapResponse(this.lastPageMap, parsed)
          this.lastPageMap = map
          for (const listener of this.listeners) listener({ seq: next.seq, map, ms: performance.now() - started })
        } catch (error) {
          console.error("Typst layout failed:", error)
        }
      }
    } finally {
      this.layoutRunning = false
    }
  }

  private readonly onFast = (event: FastPageEvent) => {
    for (const listener of this.fastListeners) {
      if ("hash" in event) listener({ kind: "same", page: event.page, hash: event.hash })
      else listener({ kind: "page", page: { page: event.page, band: event.band, carets: event.carets as PageCarets } })
    }
  }

  /** The edited paragraph's page as soon as it is drawn, ahead of the layout it belongs to. */
  onFastPage(listener: FastPageListener): () => void {
    this.fastListeners.add(listener)
    return () => this.fastListeners.delete(listener)
  }

  onLayout(listener: LayoutListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /**
   * Charts are drawn here (they are cheap and synchronous); images, diagrams
   * and drawings are resolved in the background and the document laid out
   * again once they arrive.
   */
  private syncAssets(document: EngineDocument) {
    const charts = collectCached(document.content, CHART_TYPES)
    if (!sameList(charts, this.chartNodes) || document.publishing !== this.publishing) {
      this.chartNodes = charts
      const figures = chartFigures(stripTransientEditorNodes(document.content), document.publishing)
      this.sendFigures(figures, CHART_TYPES)
    }
    const media = collectCached(document.content, MEDIA_TYPES)
    if (sameList(media, this.mediaNodes) && document.publishing === this.publishing) return
    this.publishing = document.publishing
    this.mediaNodes = media
    this.mediaSync?.abort()
    if (media.length === 0) return
    const controller = new AbortController()
    this.mediaSync = controller
    void this.resolveMedia(document, controller.signal).catch(() => {
      // An image that cannot be read shows as missing; the next edit to it tries again.
    })
  }

  private sendFigures(figures: Record<string, string>, kinds: ReadonlySet<string> | undefined) {
    const assets: EngineAssets = { figures: [], removedFigures: [] }
    for (const [id, svg] of Object.entries(figures)) {
      if (this.sentFigures.get(id) === svg) continue
      this.sentFigures.set(id, svg)
      assets.figures!.push([id, svg])
    }
    if (kinds === CHART_TYPES) {
      // Charts that are gone: everything this pass did not draw that was a chart before.
      for (const id of this.chartIds) if (!(id in figures)) { this.sentFigures.delete(id); assets.removedFigures!.push(id) }
      this.chartIds = new Set(Object.keys(figures))
    }
    if (assets.figures!.length > 0 || assets.removedFigures!.length > 0) {
      const figures = Object.fromEntries(assets.figures!)
      const removedFigures = assets.removedFigures!
      void this.queue(() => this.native().setFigures({ figures, removedFigures })).catch(() => undefined)
    }
    return assets.figures!.length > 0 || assets.removedFigures!.length > 0
  }

  private chartIds = new Set<string>()

  private async resolveMedia(document: EngineDocument, signal: AbortSignal) {
    const content = stripTransientEditorNodes(document.content)
    const { assetManifest } = await resolvePlateMedia(content, document.publishing, signal)
    if (signal.aborted) return
    const types = new Map<string, string>()
    for (const node of collect(content, MEDIA_TYPES) as { id?: unknown; type: string }[]) if (typeof node.id === "string") types.set(node.id, node.type)
    const images: [string, Uint8Array][] = []
    const figures: Record<string, string> = {}
    await Promise.all(Array.from(assetManifest.byNodeId, async ([nodeId, asset]) => {
      if (types.get(nodeId) === "img") {
        // The asset id carries the image's fingerprint and settings: the same id is the same bytes.
        if (this.sentImages.has(asset.id)) return
        images.push([imageKey(nodeId), await blobBytes(asset.file)])
        this.sentImages.add(asset.id)
      } else {
        figures[nodeId] = asset.ext === "svg" ? await asset.file.text() : await blobDataUrl(asset.file)
      }
    }))
    if (signal.aborted) return
    for (const [key, bytes] of images) void this.queue(() => this.native().setImage(key, bytes)).catch(() => undefined)
    const changed = this.sendFigures(figures, undefined)
    if ((images.length > 0 || changed) && this.latest) this.requestLayout(++this.seq, engineDocumentJson(this.latest))
  }

  /** Lays the document out; the result comes to `onLayout` listeners. Returns its sequence number. */
  layout(document: EngineDocument): number {
    if (this.failed) return this.seq
    this.latest = document
    this.seq += 1
    if (typeof desktopApp()?.typst?.layoutDelta === "function") {
      this.requestDeltaLayout(this.seq, document)
      return this.seq
    }
    this.syncAssets(document)
    this.requestLayout(this.seq, engineDocumentJson(document))
    return this.seq
  }

  /** The sequence number of the newest layout asked for. */
  get latestSeq(): number {
    return this.seq
  }

  /** Waits for every image and figure, so a file never goes out with one missing. */
  private async complete(document: EngineDocument): Promise<string> {
    this.latest = document
    this.syncAssets(document)
    this.mediaSync?.abort()
    const controller = new AbortController()
    this.mediaSync = controller
    await this.resolveMedia(document, controller.signal)
    return engineDocumentJson(document)
  }

  private async serializeForNativeRender(document: EngineDocument): Promise<{ json: string; documentPath?: string }> {
    const native = desktopApp()?.typst
    const documentPath = this.desktopDocumentPath()
    if (native && typeof native.layoutDelta === "function") {
      const clean = stripTransientEditorNodes(document.content)
      await this.syncTransientImages(clean as unknown[])
      return { json: engineDocumentJson(document), documentPath }
    }
    return { json: await this.complete(document) }
  }

  /**
   * One page (1-based) of the newest layout, drawn by Typst as SVG: the page the PDF prints.
   * Runs behind any layout already asked for; the hash says which layout it belongs to.
   */
  /** One page of the last layout: its hash, where each character of its text sits (`PageCarets`) and its drawing. */
  async pageSvg(page: number): Promise<{ hash: string; carets: PageCarets; svg: string } | undefined> {
    const native = desktopApp()?.typst
    if (this.failed || typeof native?.pageSvg !== "function") return undefined
    const buffer = await this.queue(() => native.pageSvg!(page))
    const text = new TextDecoder().decode(buffer)
    const first = text.indexOf("\n")
    const second = first < 0 ? -1 : text.indexOf("\n", first + 1)
    if (second < 0) return undefined
    return { hash: text.slice(0, first), carets: parsePageCarets(text.slice(first + 1, second)), svg: text.slice(second + 1) }
  }

  /** Whether the app can draw the editor's pages (`pageSvg`). */
  get paints(): boolean {
    return !this.failed && typeof desktopApp()?.typst?.pageSvg === "function"
  }

  async pdf(document: EngineDocument): Promise<{ bytes: Uint8Array; pageCount: number }> {
    const { json, documentPath } = await this.serializeForNativeRender(document)
    return this.queue(async () => {
      const bytes = new Uint8Array(await this.native().pdf(json, documentPath))
      return { bytes, pageCount: await this.native().pageCount() }
    })
  }

  async pagePng(document: EngineDocument, page: number, ppi: number): Promise<{ bytes: Uint8Array; pageCount: number }> {
    const { json, documentPath } = await this.serializeForNativeRender(document)
    return this.queue(async () => {
      const bytes = new Uint8Array(await this.native().png(json, page, ppi, documentPath))
      return { bytes, pageCount: await this.native().pageCount() }
    })
  }
}

function blobDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("Could not read media"))
    reader.readAsDataURL(file)
  })
}

let shared: TypstEngine | undefined

/** The tab's engine. */
export function typstEngine(): TypstEngine {
  shared ??= new TypstEngine()
  return shared
}
