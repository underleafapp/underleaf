import { fileURLToPath } from "node:url"
import type { LiveSessionPort } from "@underleaf/application-core/runtime"
import { standaloneFile } from "../standalone"
import { startLocalEditorServer, type LocalEditorMount, type LocalEditorServer } from "./server"

/** The single-file executable's embedded editor, the installed layout (`dist-cli/assets/editor`), then a source checkout's Vite build. */
export function editorDirectoryCandidates(configured?: string): string[] {
  if (configured) return [configured]
  const embedded = standaloneFile("editorDirectory")
  return [
    ...(embedded ? [embedded] : []),
    fileURLToPath(new URL("./assets/editor/", import.meta.url)),
    fileURLToPath(new URL("../../../../dist/", import.meta.url)),
  ]
}

/** A source checkout serves the browser Typst engine straight from node_modules; installs ship it in the editor build. */
const ENGINE_DIRECTORY = fileURLToPath(new URL("../../../../node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/", import.meta.url))
/** Typst's default text fonts, fetched by `scripts/build-cli.mjs` (see `scripts/typst-web-fonts.mjs`). */
const TYPST_ASSETS_DIRECTORY = fileURLToPath(new URL("../../../../.cli-runtime-cache/typst-assets/v0.13.1/", import.meta.url))

/**
 * The runtime's local editor: started on the first `open`, shared by every
 * file opened afterwards, and stopped with the runtime.
 */
export function createLocalEditorHost(options: {
  root: string
  editorDirectory?: string
  fontDirectories: () => Promise<readonly string[]>
  mount?: readonly LocalEditorMount[]
  port?: number
  /** Use a free port when `port` is taken. */
  portFallback?: boolean
}): LiveSessionPort & { server(): Promise<LocalEditorServer>; close(): Promise<void> } {
  let starting: Promise<LocalEditorServer> | undefined
  const server = () => starting ??= (async () => startLocalEditorServer({
    root: options.root,
    editorDirectories: editorDirectoryCandidates(options.editorDirectory),
    staticRoutes: { "/fonts/": await options.fontDirectories(), "/engine/": [standaloneFile("editorEngineDirectory") ?? ENGINE_DIRECTORY], "/typst-assets/": [standaloneFile("editorTypstAssetsDirectory") ?? TYPST_ASSETS_DIRECTORY] },
    ...(options.mount ? { mount: options.mount } : {}),
    ...(options.port !== undefined ? { port: options.port, portFallback: options.portFallback ?? false } : {}),
    onError: (message) => process.stderr.write(`${message}\n`),
  }))().catch((error: unknown) => { starting = undefined; throw error })
  return {
    server,
    openFile: async (request) => (await server()).openFile(request.target),
    async close() {
      if (!starting) return
      const running = await starting.catch(() => undefined)
      starting = undefined
      await running?.close()
    },
  }
}
