import { fileURLToPath } from "node:url"
import type { LiveSessionPort } from "@underleaf/application-core/runtime"
import { standaloneFile } from "../standalone"
import type { LocalAgentHost } from "../agent-host/host"
import { startLocalEditorServer, type LocalEditorMount, type LocalEditorServer } from "./server"
import type { EditorTelemetry } from "./static-files"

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
  agents?: LocalAgentHost
  telemetry?: EditorTelemetry
  telemetryDirectory?: string
}): LiveSessionPort & { server(): Promise<LocalEditorServer>; close(): Promise<void> } {
  let starting: Promise<LocalEditorServer> | undefined
  const server = () => starting ??= (async () => startLocalEditorServer({
    root: options.root,
    editorDirectories: editorDirectoryCandidates(options.editorDirectory),
    staticRoutes: { "/fonts/": await options.fontDirectories() },
    ...(options.mount ? { mount: options.mount } : {}),
    ...(options.agents ? { agents: options.agents } : {}),
    ...(options.telemetry ? { telemetry: options.telemetry } : {}),
    ...(options.telemetryDirectory ? { telemetryDirectory: options.telemetryDirectory } : {}),
    ...(options.port !== undefined ? { port: options.port, portFallback: options.portFallback ?? false } : {}),
    onError: (message) => process.stderr.write(`${message}\n`),
  }))().catch((error: unknown) => { starting = undefined; throw error })
  return {
    server,
    openFile: async (request) => (await server()).openFile(request.target),
    openHome: async () => ({ url: `${(await server()).url}/` }),
    async close() {
      if (!starting) return
      const running = await starting.catch(() => undefined)
      starting = undefined
      await running?.close()
    },
  }
}
