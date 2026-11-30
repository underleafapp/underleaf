import { watch } from "node:fs"
import { basename, dirname } from "node:path"
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { createNodeRuntime } from "@underleaf/runtime-node/runtime"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { registerUnderleafTools } from "./tools"
import { fitToMaxPages } from "./fit-pages"
import { serverInstructions } from "./instructions"
import { closeFileSessions, fileSessionFor, openFileSession } from "./tools/documents"
import { createPreviewWriter } from "@underleaf/runtime-node/render/preview-writer"
import { createLivePreviewHandler, DEFAULT_LIVE_PREVIEW_PORT, LIVE_PREVIEW_MOUNT_PREFIX, mountLivePreview, startLivePreviewServer, type LivePreviewHandler, type LivePreviewServer } from "@underleaf/runtime-node/render/preview-server"
import type { LocalEditorMount } from "@underleaf/runtime-node/local-editor/server"

export interface RunMcpServerOptions {
  projectRoot: string
  stateDirectory?: string
  /** Re-render `<name>.pdf` beside a local document after each write (default on). */
  autoPreview?: boolean
  /**
   * Serve the auto-preview as a live page on localhost and return its URL in
   * write results (default on with autoPreview). A port number pins the port.
   */
  livePreview?: boolean | { port: number }
  runtime?: UnderleafAgentRuntime & { close?: () => Promise<void> }
  createRuntime?: (options: { projectRoot: string; stateDirectory?: string; source: "mcp"; editorMounts?: readonly LocalEditorMount[]; editorPort?: number }) => Promise<UnderleafAgentRuntime & { close(): Promise<void> }>
  signal?: AbortSignal
}

export interface UnderleafMcpServer {
  server: McpServer
  close(): Promise<void>
}

/** Build one official MCP server over the shared agent runtime. */
export async function createUnderleafMcpServer(options: RunMcpServerOptions): Promise<UnderleafMcpServer> {
  // One localhost server: the local editor (started by `open` or the first
  // local write) also serves the read-only preview at /preview/.
  let previewHandler: LivePreviewHandler | undefined
  const port = typeof options.livePreview === "object" ? options.livePreview.port : DEFAULT_LIVE_PREVIEW_PORT
  const runtime = options.runtime ?? await (options.createRuntime ?? createNodeRuntime)({
    projectRoot: options.projectRoot,
    ...(options.stateDirectory ? { stateDirectory: options.stateDirectory } : {}),
    source: "mcp",
    editorMounts: [mountLivePreview(() => previewHandler)],
    ...(options.livePreview === false ? {} : { editorPort: port }),
  })
  const server = new McpServer({ name: "underleaf", version: "0.1.0" }, { maxToolInputElements: 50_000, instructions: serverInstructions(options.projectRoot) })
  const previews = options.autoPreview === false ? undefined : createPreviewWriter(runtime)
  if (previews && options.livePreview !== false) previewHandler = createLivePreviewHandler({ previews })
  const live = previews && previewHandler ? lazyLivePreview(previews, previewHandler, port) : undefined
  const toolRuntime = previews ? withAutoPreview(runtime, previews, live, previewHandler) : runtime
  try {
    registerUnderleafTools(server, toolRuntime, options.projectRoot)
  } catch (error) {
    previews?.close()
    previewHandler?.close()
    await live?.close()
    await server.close().catch(() => undefined)
    await runtime.close?.().catch(() => undefined)
    throw error
  }

  let closing: Promise<void> | undefined
  return {
    server,
    close() {
      previews?.close()
      previewHandler?.close()
      if (!closing) closing = Promise.all([closeResources(server, runtime), live?.close()]).then(() => undefined)
      return closing
    },
  }
}

/** Run the official MCP stdio transport, keeping protocol messages on stdout. */
export async function runMcpServer(options: RunMcpServerOptions): Promise<void> {
  const controller = await createUnderleafMcpServer(options)
  const server = controller.server
  const transport = new StdioServerTransport()

  let finish!: () => void
  const finished = new Promise<void>((resolve) => { finish = resolve })
  let closing: Promise<void> | undefined
  const close = (): Promise<void> => {
    if (!closing) closing = controller.close().finally(finish)
    return closing
  }
  const requestClose = () => { void close().catch(() => undefined) }
  const handleSignal = requestClose
  const handleInputEnd = requestClose
  const onAbort = requestClose
  transport.onclose = finish
  transport.onerror = (error) => process.stderr.write(`Underleaf MCP transport error: ${error.message}\n`)
  process.once("SIGINT", handleSignal)
  process.once("SIGTERM", handleSignal)
  process.stdin.once("end", handleInputEnd)
  options.signal?.addEventListener("abort", onAbort, { once: true })

  try {
    await server.connect(transport)
    if (options.signal?.aborted) requestClose()
    await finished
  } finally {
    process.off("SIGINT", handleSignal)
    process.off("SIGTERM", handleSignal)
    process.stdin.off("end", handleInputEnd)
    options.signal?.removeEventListener("abort", onAbort)
    await close().catch((error: unknown) => {
      process.stderr.write(`Underleaf MCP server shutdown failed: ${error instanceof Error ? error.message : "unknown error"}\n`)
    })
  }
}

async function closeResources(
  server: McpServer,
  runtime: UnderleafAgentRuntime & { close?: () => Promise<void> },
): Promise<void> {
  const errors: unknown[] = []
  try { await closeFileSessions() } catch (error) { errors.push(error) }
  try { await server.close() } catch (error) { errors.push(error) }
  try { await runtime.close?.() } catch (error) { errors.push(error) }
  if (errors.length) throw new AggregateError(errors, "One or more Underleaf MCP resources could not be closed.")
}

/**
 * Every successful write to a local file renders the PDF beside it before the
 * result returns, so the write's result is the whole check: diagnostics, plus
 * `pdf` or `renderError`. An agent needs no separate check or render call.
 * A failed or slow render never fails the write; a render that takes longer
 * than RENDER_WAIT_MS finishes in the background (`pdfPending`).
 */
const RENDER_WAIT_MS = 120_000
function withAutoPreview<T extends UnderleafAgentRuntime>(
  runtime: T,
  previews: ReturnType<typeof createPreviewWriter>,
  live?: ReturnType<typeof lazyLivePreview>,
  previewHandler?: LivePreviewHandler,
): T {
  const wrapped: T = {
    ...runtime,
    // A local file opened in the editor also gets the read-only preview on the editor's port.
    ...(previewHandler ? {
      live: {
        ...runtime.live,
        async openFile(request, signal) {
          const session = await runtime.live.openFile(request, signal)
          previews.schedule(session.path)
          // The person's edits reach the file through the editor's bridge, not through these tools.
          const watcher = watch(dirname(session.path), (_event, name) => {
            if (!name || name.toString() === basename(session.path)) previews.schedule(session.path)
          })
          void session.closed.finally(() => watcher.close())
          session.previewUrl = `${new URL(session.url).origin}${LIVE_PREVIEW_MOUNT_PREFIX}/${previewHandler.track(session.path)}`
          return session
        },
      },
    } : {}),
    operations: {
      ...runtime.operations,
      async apply(envelope, actor, signal) {
        const result = await runtime.operations.apply(envelope, actor, signal)
        if (!result.ok || !result.applied || result.target.kind !== "local") return result
        const path = result.target.path
        // The person watches one editor per file; the write shows there before this returns.
        const shown = live ? await showInEditor(wrapped, path) : undefined
        const editor = shown?.url
        const url = editor ? undefined : await live?.track(path)
        let timer: ReturnType<typeof setTimeout> | undefined
        const rendered = await Promise.race([
          previews.renderNow(path),
          new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), RENDER_WAIT_MS) as unknown as typeof timer }),
        ]).finally(() => clearTimeout(timer))
        // A document with max-pages that printed longer is tightened and printed again before the result returns.
        const fitted = rendered && !rendered.error ? await fitToMaxPages({ runtime, actor, result, printed: rendered, render: () => previews.renderNow(path), ...(signal ? { signal } : {}) }) : undefined
        const final = fitted?.result ?? result
        const state = (fitted?.printed as typeof rendered) ?? rendered ?? previews.state(path)
        const pdf = state?.path ?? path.replace(/\.underleaf$/i, "") + ".pdf"
        // Only the print knows page count and layout overflow: report both, so a resume that spilled onto page 2 is not "done".
        const printed = rendered && !rendered.error ? state : undefined
        // The editor had unsaved typing in a block this write changed: it kept the person's text there. Never silent.
        const kept = shown?.keptEditorBlocks.length ? [{ code: "editor-kept-unsaved-edit", severity: "warning" as const, message: `Someone was editing ${shown.keptEditorBlocks.map((id) => `{#${id}}`).join(", ")} in the editor, and their unsaved text there was kept over this write. Read the document and apply your change to those blocks again.` }] : []
        const extra = [...(printed?.warnings ?? []), ...(fitted?.diagnostic ? [fitted.diagnostic] : []), ...kept]
        return {
          ...final,
          ...(extra.length ? { diagnostics: [...final.diagnostics, ...extra] } : {}),
          ...(rendered === undefined ? { pdfPending: pdf } : rendered.error ? { renderError: rendered.error } : { pdf, ...(printed?.pages ? { pages: printed.pages } : {}) }),
          ...(editor ? { editorUrl: editor } : url ? { previewUrl: url } : {}),
        }
      },
    },
  }
  return wrapped
}

/**
 * Make sure the file is open in the local editor and holds this write, and
 * return the editor URL. Undefined when the editor can't start (a build
 * without it); the caller then falls back to the read-only preview.
 */
let editorUnavailable = false
async function showInEditor(runtime: UnderleafAgentRuntime, path: string): Promise<{ url: string; keptEditorBlocks: string[] } | undefined> {
  if (editorUnavailable) return undefined
  try {
    const running = fileSessionFor(path)
    if (running) {
      const synced = await running.sync?.()
      return { url: running.url, keptEditorBlocks: synced ? synced.keptEditorBlocks : [] }
    }
    return { url: (await openFileSession(runtime, { kind: "local", path }, path)).url, keptEditorBlocks: [] }
  } catch (error) {
    editorUnavailable = true
    process.stderr.write(`Underleaf local editor unavailable, using the read-only preview: ${error instanceof Error ? error.message : String(error)}\n`)
    return undefined
  }
}

/**
 * Start the localhost preview on the first local write, not at launch, so an
 * MCP server that never touches a local file never opens a port. A failure to
 * start is remembered and the write results simply carry no URL.
 */
function lazyLivePreview(previews: ReturnType<typeof createPreviewWriter>, handler: LivePreviewHandler, port?: number) {
  let starting: Promise<LivePreviewServer | undefined> | undefined
  let closed = false
  return {
    async track(documentPath: string): Promise<string | undefined> {
      if (closed) return undefined
      starting ??= startLivePreviewServer({ previews, handler, ...(port === undefined ? {} : { port }) }).catch((error: unknown) => {
        process.stderr.write(`Underleaf live preview unavailable: ${error instanceof Error ? error.message : String(error)}\n`)
        return undefined
      })
      const server = await starting
      return server?.track(documentPath)
    },
    async close(): Promise<void> {
      closed = true
      const server = await starting
      await server?.close()
    },
  }
}
