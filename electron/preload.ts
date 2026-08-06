import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron"

contextBridge.exposeInMainWorld("underleafDesktop", {
  invoke: (cmd: string, args?: unknown) => ipcRenderer.invoke("desktop:invoke", cmd, args),
  on: (channel: string, cb: (payload: unknown) => void) => {
    const listener = (_event: IpcRendererEvent, payload: unknown) => cb(payload)
    ipcRenderer.on(channel, listener)
    return () => ipcRenderer.removeListener(channel, listener)
  },
  openExternal: (url: string) => ipcRenderer.invoke("desktop:invoke", "open_external", { url }),
})
