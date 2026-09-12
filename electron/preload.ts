import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron"
import { createDesktopCapabilities, type DesktopCapabilities } from "../src/lib/desktop-capabilities.ts"
import {
  DESKTOP_AUTH_LISTENER_READY_CHANNEL,
  DESKTOP_EVENT_CHANNELS,
  DESKTOP_INVOKE_CHANNEL,
  isDesktopCommand,
  isDesktopEventChannel,
  parseDesktopEventPayload,
  type DesktopCommand,
  type DesktopCommandArgs,
  type DesktopCommandResult,
  type DesktopEventChannel,
  type DesktopEventPayload,
} from "../src/lib/desktop-contract.ts"

const ALLOWED_CHANNELS = new Set<DesktopEventChannel>(DESKTOP_EVENT_CHANNELS)

type DesktopBridge = {
  platform: string
  invoke<C extends DesktopCommand>(
    cmd: C,
    args?: DesktopCommandArgs<C>,
  ): Promise<DesktopCommandResult<C>>
  on<C extends DesktopEventChannel>(
    channel: C,
    cb: (payload: DesktopEventPayload<C>) => void,
  ): () => void
  openExternal(url: string): Promise<void>
  authListenerReady(): Promise<unknown>
  capabilities: DesktopCapabilities
}

const invoke = <C extends DesktopCommand>(
  cmd: C,
  args?: DesktopCommandArgs<C>,
): Promise<DesktopCommandResult<C>> => {
  // Main performs the authoritative runtime schema validation. The preload
  // still rejects unknown command names before they reach ipcRenderer, while
  // keeping this small bridge usable by older renderer bundles during reload.
  if (!isDesktopCommand(cmd)) {
    throw new Error(`Unknown command: ${String(cmd)}`)
  }
  return ipcRenderer.invoke(DESKTOP_INVOKE_CHANNEL, cmd, args) as Promise<DesktopCommandResult<C>>
}

const transport = {
  invoke,
  on: <C extends DesktopEventChannel>(channel: C, cb: (payload: DesktopEventPayload<C>) => void) => {
    if (!isDesktopEventChannel(channel) || !ALLOWED_CHANNELS.has(channel)) {
      throw new Error(`Blocked channel: ${channel}`)
    }
    const listener = (_event: IpcRendererEvent, payload: unknown) => {
      try {
        cb(parseDesktopEventPayload(channel, payload))
      } catch {
        // Main-process events are trusted, but dropping malformed payloads
        // keeps a renderer callback from receiving an unexpected shape.
      }
    }
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  },
  openExternal: (url: string) => invoke("open_external", { url }),
  authListenerReady: () => ipcRenderer.invoke(DESKTOP_AUTH_LISTENER_READY_CHANNEL).then(() => undefined),
}

const capabilities = createDesktopCapabilities(transport)

contextBridge.exposeInMainWorld("underleafDesktop", {
  platform: process.platform,
  invoke,
  on: transport.on,
  capabilities,
  openExternal: (url: string) => invoke("open_external", { url }),
  authListenerReady: transport.authListenerReady,
} satisfies DesktopBridge)
