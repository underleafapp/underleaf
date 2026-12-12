// The end-to-end tests' `window.__TAURI_INTERNALS__`: the app's bridge (apps/tauri/src-tauri/src/bridge.js)
// calls `invoke` as it would in the app, and this sends each command to the test bridge
// (crates/underleaf-e2e-bridge) over HTTP. System menus and alerts can't be drawn here, so they wait in
// `window.__e2e` for the test to answer (e2e/support/app.ts: `pickMenu`, `answerConfirm`).
(() => {
  const windowId = Math.random().toString(36).slice(2)
  const callbacks = new Map()
  let nextCallback = 1
  const e2e = (window.__e2e = { menus: [], confirms: [], invoked: [] })
  const local = {
    native_menu: (args) => new Promise((resolve) => e2e.menus.push({ items: args.items, x: args.x, y: args.y, resolve })),
    native_confirm: (args) => new Promise((resolve) => e2e.confirms.push({ ...args, resolve })),
  }
  window.__TAURI_INTERNALS__ = {
    transformCallback(callback) {
      const id = nextCallback++
      callbacks.set(id, callback)
      return id
    },
    async invoke(cmd, args, options) {
      e2e.invoked.push(cmd)
      if (local[cmd]) return local[cmd](args ?? {})
      const raw = args instanceof Uint8Array || args instanceof ArrayBuffer
      const headers = { "x-underleaf-window": windowId, ...(options?.headers ?? {}) }
      headers["content-type"] = raw ? "application/octet-stream" : "application/json"
      const response = await fetch(`/__tauri/invoke/${encodeURIComponent(cmd)}`, {
        method: "POST",
        headers,
        body: raw ? args : JSON.stringify(args ?? {}),
      })
      const type = response.headers.get("content-type") ?? ""
      if (!response.ok) throw await response.json()
      return type.startsWith("application/octet-stream") ? response.arrayBuffer() : response.json()
    },
  }
})()
