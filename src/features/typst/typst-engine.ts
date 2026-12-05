import type { Value } from "platejs"
import type { PublishingSettings } from "@underleaf/document-core/schema"
import { chartFigures } from "@underleaf/document-export/typst-figures"
import { stripTransientEditorNodes } from "@/editor/document/document-persistence-utils"
import { resolvePlateMedia } from "@/editor/export/media/media"
import type { EngineAssets, FromWorker, PageMap, ToWorker } from "./protocol"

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

const MEDIA_TYPES = new Set(["img", "mermaid", "drawing"])
const CHART_TYPES = new Set(["barchart", "plot"])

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

function sameList(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index])
}

/** The document as the engine reads it, with images pointing at their keys. */
export function engineDocumentJson(document: EngineDocument): string {
  const content = stripTransientEditorNodes(document.content)
  return JSON.stringify(
    { title: document.title, content, publishing: document.publishing, variables: document.variables },
    (_key, value: unknown) => {
      if (value && typeof value === "object" && (value as { type?: unknown }).type === "img") {
        const node = value as { id?: unknown }
        if (typeof node.id === "string") return { ...value, url: imageKey(node.id) }
      }
      return value
    },
  )
}

function blobBytes(file: Blob): Promise<Uint8Array> {
  return file.arrayBuffer().then((buffer) => new Uint8Array(buffer))
}

export class TypstEngine {
  private worker: Worker | undefined
  private seq = 0
  private nextFileId = 0
  private readonly files = new Map<number, { resolve: (value: { bytes: Uint8Array; pageCount: number }) => void; reject: (error: Error) => void }>()
  private readonly listeners = new Set<LayoutListener>()
  private failed: string | undefined
  /** What the worker holds. */
  private mediaNodes: unknown[] = []
  private chartNodes: unknown[] = []
  private publishing: unknown
  private readonly sentFigures = new Map<string, string>()
  private readonly sentImages = new Set<string>()
  private mediaSync: AbortController | undefined
  private latest: EngineDocument | undefined

  /** Whether the engine could not start (not built, or WebAssembly refused); the page view then lays out on its own. */
  get unavailable(): string | undefined {
    return this.failed
  }

  private start(): Worker {
    if (this.worker) return this.worker
    const worker = new Worker(new URL("./typst.worker.ts", import.meta.url), { type: "module", name: "typst" })
    worker.onmessage = (event: MessageEvent<FromWorker>) => this.receive(event.data)
    worker.onerror = (event) => this.fail(event.message || "The layout engine stopped.")
    this.worker = worker
    return worker
  }

  private fail(message: string) {
    this.failed = message
    for (const pending of this.files.values()) pending.reject(new Error(message))
    this.files.clear()
  }

  private receive(message: FromWorker) {
    switch (message.type) {
      case "layout":
        for (const listener of this.listeners) listener({ seq: message.seq, map: message.map, ms: message.ms })
        return
      case "file":
      case "file-error": {
        const pending = this.files.get(message.id)
        this.files.delete(message.id)
        if (!pending) return
        if (message.type === "file") pending.resolve({ bytes: message.bytes, pageCount: message.pageCount })
        else pending.reject(new Error(message.message))
        return
      }
      case "fatal":
        this.fail(message.message)
        return
      default:
    }
  }

  private post(message: ToWorker, transfer: Transferable[] = []) {
    this.start().postMessage(message, transfer)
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
    const charts = collect(document.content, CHART_TYPES)
    if (!sameList(charts, this.chartNodes) || document.publishing !== this.publishing) {
      this.chartNodes = charts
      const figures = chartFigures(stripTransientEditorNodes(document.content), document.publishing)
      this.sendFigures(figures, CHART_TYPES)
    }
    const media = collect(document.content, MEDIA_TYPES)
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
    if (assets.figures!.length > 0 || assets.removedFigures!.length > 0) this.post({ type: "assets", assets })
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
    if (images.length > 0) this.post({ type: "assets", assets: { images } }, images.map(([, bytes]) => bytes.buffer as ArrayBuffer))
    const changed = this.sendFigures(figures, undefined)
    if ((images.length > 0 || changed) && this.latest) this.post({ type: "layout", seq: ++this.seq, document: engineDocumentJson(this.latest) })
  }

  /** Lays the document out; the result comes to `onLayout` listeners. Returns its sequence number. */
  layout(document: EngineDocument): number {
    if (this.failed) return this.seq
    this.latest = document
    this.syncAssets(document)
    this.seq += 1
    this.post({ type: "layout", seq: this.seq, document: engineDocumentJson(document) })
    return this.seq
  }

  /** The sequence number of the newest layout asked for. */
  get latestSeq(): number {
    return this.seq
  }

  private file(message: { type: "pdf"; document: string } | { type: "png"; document: string; page: number; ppi: number }): Promise<{ bytes: Uint8Array; pageCount: number }> {
    if (this.failed) return Promise.reject(new Error(this.failed))
    const id = ++this.nextFileId
    return new Promise((resolve, reject) => {
      this.files.set(id, { resolve, reject })
      this.post({ ...message, id } as ToWorker)
    })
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

  async pdf(document: EngineDocument): Promise<{ bytes: Uint8Array; pageCount: number }> {
    return this.file({ type: "pdf", document: await this.complete(document) })
  }

  async pagePng(document: EngineDocument, page: number, ppi: number): Promise<{ bytes: Uint8Array; pageCount: number }> {
    return this.file({ type: "png", document: await this.complete(document), page, ppi })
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
