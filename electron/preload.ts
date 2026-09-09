import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron"

const ALLOWED_CHANNELS = new Set(["pty-output", "pty-close", "run-output", "run-result", "menu-action", "open-file-request", "auth-complete"])

contextBridge.exposeInMainWorld("underleafDesktop", {
  platform: process.platform,
  invoke: (cmd: string, args?: unknown) => ipcRenderer.invoke("desktop:invoke", cmd, args),
  on: (channel: string, cb: (payload: unknown) => void) => {
    if (!ALLOWED_CHANNELS.has(channel)) {
      throw new Error(`Blocked channel: ${channel}`)
    }
    const listener = (_event: IpcRendererEvent, payload: unknown) => cb(payload)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  },
  openExternal: (url: string) => ipcRenderer.invoke("desktop:invoke", "open_external", { url }),
  authListenerReady: () => ipcRenderer.invoke("desktop:auth-listener-ready"),
})
