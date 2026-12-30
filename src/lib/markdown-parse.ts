/// <reference types="node" />

/**
 * Underleaf Markdown into Plate nodes, by the one Rust parser (`underleaf_markdown::paste`): the app
 * and the editor `underleaf open` serves ask the engine; the browser editor runs the same code as
 * WebAssembly (crates/underleaf-wasm, built by `bun run build:wasm` into src/generated/), loaded on
 * first use. There is no second parser in TypeScript to drift from it.
 */
import { desktopApp, type BibtexParseRequest, type BibtexParseResult, type MarkdownPasteRequest } from "@/lib/desktop-app"
import type { MarkdownPasteInspection, ParsedMarkdown } from "@underleaf/contracts/editor-commands"

type Exports = {
  memory: WebAssembly.Memory
  alloc(len: number): number
  dealloc(ptr: number, len: number): void
  result_ptr(): number
  result_len(): number
  parse_paste(ptr: number, len: number): void
  export_markdown(ptr: number, len: number): void
  parse_bibtex(ptr: number, len: number): void
  compile_drawing_shapes(ptr: number, len: number): void
  sample_plot(ptr: number, len: number): void
}

let loading: Promise<Exports> | null = null
let engine: Exports | undefined

async function wasmBytes(): Promise<ArrayBuffer> {
  if (import.meta.env.MODE === "test") {
    // Tests run in Node: the file the build makes, read from disk.
    const { readFile } = await import(/* @vite-ignore */ "node:fs/promises")
    const bytes: Uint8Array = await readFile(`${process.cwd()}/src/generated/underleaf.wasm`)
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  }
  const response = await fetch(new URL("../generated/underleaf.wasm", import.meta.url))
  if (!response.ok) throw new Error(`The Markdown codec did not load (${response.status}).`)
  return response.arrayBuffer()
}

function load(): Promise<Exports> {
  loading ??= (async () => {
    const bytes = await wasmBytes()
    let memory: WebAssembly.Memory | null = null
    const { instance } = await WebAssembly.instantiate(bytes, {
      env: { random_fill: (ptr: number, len: number) => { crypto.getRandomValues(new Uint8Array(memory!.buffer, ptr, len)) } },
    })
    const exports = instance.exports as unknown as Exports
    memory = exports.memory
    engine = exports
    return exports
  })()
  loading.catch(() => { loading = null })
  return loading
}

type Command = "parse_paste" | "export_markdown" | "parse_bibtex" | "compile_drawing_shapes" | "sample_plot"

function callLoaded<T>(engine: Exports, name: Command, request: unknown): T {
  const input = new TextEncoder().encode(JSON.stringify(request))
  const ptr = engine.alloc(input.length)
  try {
    new Uint8Array(engine.memory.buffer, ptr, input.length).set(input)
    engine[name](ptr, input.length)
  } finally {
    engine.dealloc(ptr, input.length)
  }
  return JSON.parse(new TextDecoder().decode(new Uint8Array(engine.memory.buffer, engine.result_ptr(), engine.result_len()))) as T
}

async function call<T>(name: Command, request: unknown): Promise<T> {
  return callLoaded(await load(), name, request)
}

export async function loadDocumentWasm(): Promise<void> {
  await load()
}

export function documentWasmLoaded(): boolean {
  return engine !== undefined
}

export function samplePlotExpressions(request: { expressions: string[]; xMin: number; xMax: number }) {
  return engine && callLoaded<import("@underleaf/document-export/function-plot-svg").PlotSamples>(engine, "sample_plot", request)
}

/** Clipboard or agent Markdown as nodes with IDs that are new to `existingIds`, or null when it is not Markdown worth parsing. */
export async function parseMarkdown(request: MarkdownPasteRequest): Promise<ParsedMarkdown | null> {
  const result = await requestMarkdown(request)
  return result && "nodes" in result ? result : null
}

export async function inspectMarkdownPaste(request: MarkdownPasteRequest): Promise<MarkdownPasteInspection> {
  const result = await requestMarkdown({ ...request, inspect: true })
  if (!result || !("source" in result)) throw new Error("The Markdown codec could not inspect the paste.")
  return result
}

function requestMarkdown(request: MarkdownPasteRequest) {
  const app = desktopApp()?.markdown?.parsePaste
  if (app) return app(request)
  return call<ParsedMarkdown | MarkdownPasteInspection | null>("parse_paste", request)
}

export async function serializeMarkdown(content: unknown[], publishing: unknown): Promise<string> {
  const request = { content, publishing }
  const serialize = desktopApp()?.markdown?.serialize
  const result = serialize ? await serialize(request) : await call<string | null>("export_markdown", request)
  if (typeof result !== "string") throw new Error("The Markdown codec could not read this document.")
  return result
}

/** Parse (and optionally merge) BibTeX via the single Rust implementation (engine or WASM). */
export async function parseBibtex(request: BibtexParseRequest): Promise<BibtexParseResult> {
  const app = desktopApp()?.document?.parseBibtex
  if (app) return app(request)
  return call<BibtexParseResult>("parse_bibtex", request)
}

/** Compile agent drawing shapes to strokes via the single Rust implementation (engine or WASM). */
export async function compileDrawingShapes(shapes: unknown[]): Promise<Array<Record<string, unknown>>> {
  const app = desktopApp()?.document?.compileDrawingShapes
  if (app) return app({ shapes })
  return call<Array<Record<string, unknown>>>("compile_drawing_shapes", { shapes })
}
