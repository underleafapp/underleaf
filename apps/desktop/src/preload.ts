import { contextBridge, ipcRenderer } from "electron"

// What the page sees of the app (src/lib/desktop-app.ts reads it). The window
// on macOS has no visible title bar: the page draws to the top edge and leaves
// `titlebar.inset` pixels for the traffic lights in its 52px header.

const mac = process.platform === "darwin"

contextBridge.exposeInMainWorld("__UNDERLEAF_APP__", {
  version: 3,
  shell: "electron",
  platform: process.platform,
  titlebar: mac ? { height: 52, inset: 84 } : null,
  print: (html: string, title?: string, pagedBundle?: string) => ipcRenderer.invoke("underleaf:print", { html, title, pagedBundle }),
  restartToUpdate: () => ipcRenderer.invoke("underleaf:restart-to-update"),
  onUpdateReady: (listener: (version: string) => void) => {
    const handler = (_event: unknown, version: string) => listener(version)
    ipcRenderer.on("underleaf:update-ready", handler)
    return () => { ipcRenderer.off("underleaf:update-ready", handler) }
  },
})
