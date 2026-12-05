/// <reference lib="webworker" />
/**
 * Runs the Typst engine off the main thread, so typing never waits on layout.
 * Layout requests coalesce: one that arrives while another runs replaces any
 * still waiting, so the page only ever catches up to the newest text.
 */
import init, { Engine, wasmUrl } from "underleaf-typst-wasm"
import { catalogFontUrls } from "@underleaf/document-export/fonts"
import type { FromWorker, ToWorker } from "./protocol"

declare const self: DedicatedWorkerGlobalScope

const post = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, transfer)

let engine: Engine | undefined
const ready = (async () => {
  const started = performance.now()
  await init({ module_or_path: wasmUrl })
  const created = new Engine()
  // The whole catalog (about 4 MB): a document may switch typeface at any time.
  const fonts = await Promise.all(catalogFontUrls().map(async (url) => {
    const response = await fetch(url)
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : undefined
  }))
  for (const font of fonts) if (font) created.addFont(font)
  engine = created
  post({ type: "ready", ms: Math.round(performance.now() - started) })
})().catch((error: unknown) => {
  post({ type: "fatal", message: error instanceof Error ? error.message : String(error) })
  throw error
})

/** Work waiting for the engine, oldest first. Layouts are coalesced into one slot. */
const queue: ToWorker[] = []
let running = false

function enqueue(message: ToWorker) {
  if (message.type === "assets") {
    // Assets apply in order with everything else, but never wait behind a layout that is about to be replaced.
    queue.push(message)
  } else if (message.type === "layout") {
    const waiting = queue.findIndex((item) => item.type === "layout")
    if (waiting >= 0) queue.splice(waiting, 1)
    queue.push(message)
  } else queue.push(message)
  if (!running) void drain()
}

async function drain() {
  running = true
  try {
    await ready
  } catch {
    running = false
    return
  }
  while (queue.length > 0) {
    const message = queue.shift()!
    handle(message)
    // Let new messages arrive (and replace a waiting layout) between jobs.
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  running = false
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function handle(message: ToWorker) {
  const live = engine!
  switch (message.type) {
    case "assets": {
      const { images = [], figures = [], removedFigures = [] } = message.assets
      for (const [key, bytes] of images) live.setImage(key, bytes)
      for (const [id, figure] of figures) live.setFigure(id, figure)
      for (const id of removedFigures) live.removeFigure(id)
      return
    }
    case "layout": {
      const started = performance.now()
      try {
        const map = JSON.parse(live.layout(message.document))
        post({ type: "layout", seq: message.seq, map, ms: performance.now() - started })
      } catch (error) {
        post({ type: "layout-error", seq: message.seq, message: errorText(error) })
      }
      return
    }
    case "pdf":
    case "png": {
      try {
        const map = JSON.parse(live.layout(message.document)) as { pageCount: number }
        const bytes = message.type === "pdf" ? live.pdf() : live.pagePng(message.page, message.ppi)
        post({ type: "file", id: message.id, bytes, pageCount: map.pageCount }, [bytes.buffer])
      } catch (error) {
        post({ type: "file-error", id: message.id, message: errorText(error) })
      }
    }
  }
}

self.onmessage = (event: MessageEvent<ToWorker>) => enqueue(event.data)
