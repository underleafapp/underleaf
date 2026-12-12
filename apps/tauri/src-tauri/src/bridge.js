// What the page sees of the app (src/lib/desktop-app.ts reads it), injected into every window by
// lib.rs. The end-to-end tests (e2e/) run this same file over a fetch-based `__TAURI_INTERNALS__`.
(() => {
  if (window.__UNDERLEAF_APP__ || !/^(127\.0\.0\.1|localhost|underleaf\.localhost)$/.test(location.hostname)) return
  const invoke = (cmd, args, options) => window.__TAURI_INTERNALS__.invoke(cmd, args, options)
  // A command that streams events back over a Tauri channel; resolves when the command returns.
  const stream = (start, onEvent) => {
    const pending = new Map()
    let next = 0
    const id = window.__TAURI_INTERNALS__.transformCallback((chunk) => {
      pending.set(chunk.index, chunk)
      while (pending.has(next)) {
        const item = pending.get(next)
        pending.delete(next++)
        if (!item.end) onEvent(item.message)
      }
    })
    return start("__CHANNEL__:" + id)
  }
  const listeners = new Set()
  window.__UNDERLEAF_APP__ = {
    version: 3,
    appVersion: "__APP_VERSION__",
    shell: "tauri",
    platform: "__PLATFORM__",
    titlebar: __TITLEBAR__,
    setWindowMode: (mode) => invoke("set_window_mode", { mode }),
    openEditor: (url) => invoke("open_editor", { url }),
    openSettings: (section) => invoke("open_settings", { section }),
    setWindowLook: (material, theme) => invoke("set_window_look", { material, theme }),
    restartToUpdate: () => invoke("restart_to_update"),
    closeWindow: () => invoke("close_window"),
    printDocument: (request) => invoke("print_document", { request }),
    pdfSizes: (request) => invoke("pdf_sizes", { request }),
    typst: {
      setImage: (key, bytes) => invoke("typst_set_image", bytes, { headers: { key: encodeURIComponent(key) } }),
      setFigures: (assets) => invoke("typst_set_figures", { assets }),
      layout: (document) => invoke("typst_layout", { document }),
      layoutDelta: (delta) => invoke("typst_layout_delta", { delta }),
      pdf: (document, documentPath) => invoke("typst_pdf", { document, documentPath }),
      png: (document, page, ppi, documentPath) => invoke("typst_png", { document, page, ppi, documentPath }),
      pageCount: () => invoke("typst_page_count"),
      figure: (id) => invoke("typst_figure", { id }),
    },
    editor: {
      open: (path) => invoke("editor_open", { path }),
      save: (path, state, baseDigest) => invoke("editor_save", { path, state, baseDigest }),
      saveDelta: (path, delta, baseDigest) => invoke("editor_save_delta", { path, delta, baseDigest }),
      compareVersion: (path, version, currentContent) => invoke("editor_compare_version", { path, version, currentContent }),
      close: (path) => invoke("editor_close", { path }),
      versions: (path, before, limit) => invoke("editor_versions", { path, before, limit }),
      version: (path, version) => invoke("editor_version", { path, version }),
      checkpoint: (path, label) => invoke("editor_checkpoint", { path, label }),
      chats: (path) => invoke("editor_chats", { path }),
      saveChats: (path, chats) => invoke("editor_save_chats", { path, chats }),
      upload: (path, key, contentType, bytes) => invoke("editor_upload", bytes, { headers: { path: encodeURIComponent(path), key, "x-content-type": contentType } }),
      onChanged: (listener) => {
        const handler = window.__TAURI_INTERNALS__.transformCallback((event) => listener(event.payload))
        const registered = invoke("plugin:event|listen", { event: "editor-changed", target: { kind: "Any" }, handler })
        return () => { registered.then((eventId) => invoke("plugin:event|unlisten", { event: "editor-changed", eventId })).catch(() => {}) }
      },
    },
    library: {
      list: (trashed) => invoke("library_list", { trashed }),
      preview: (path) => invoke("library_preview", { path }),
      templates: () => invoke("library_templates"),
      create: (title, template) => invoke("library_create", { title, template }),
      open: (path) => invoke("library_open", { path }),
      rename: (path, title) => invoke("library_rename", { path, title }),
      duplicate: (path) => invoke("library_duplicate", { path }),
      trash: (path) => invoke("library_trash", { path }),
      restore: (path) => invoke("library_restore", { path }),
      delete: (path) => invoke("library_delete", { path }),
      import: (bytes) => invoke("library_import", bytes),
      export: (path) => invoke("library_export", { path }),
    },
    agents: {
      list: () => invoke("agents_list"),
      run: (request, onEvent) => stream((events) => invoke("agents_run", { request, events }), onEvent),
      cancel: (sessionId) => invoke("agents_cancel", { sessionId }),
      approve: (id, allow) => invoke("agents_approve", { id, allow }),
      onApproval: (listener) => {
        const listen = (event, pick) => {
          const handler = window.__TAURI_INTERNALS__.transformCallback((e) => listener(pick(e.payload)))
          const registered = invoke("plugin:event|listen", { event, target: { kind: "Any" }, handler })
          return () => { registered.then((eventId) => invoke("plugin:event|unlisten", { event, eventId })).catch(() => {}) }
        }
        const stopOpen = listen("agents-approval", (payload) => ({ type: "ask", ...payload }))
        const stopClosed = listen("agents-approval-closed", (payload) => ({ type: "closed", ...payload }))
        return () => { stopOpen(); stopClosed() }
      },
      setup: (agent, login, onEvent) => stream((events) => invoke("agents_setup", { agent, login, events }), onEvent),
      cancelSetup: (agent) => invoke("agents_setup_cancel", { agent }),
      inlineAi: (request) => invoke("inline_ai", { request }),
    },
    mcp: {
      status: (agent) => invoke("mcp_status", { agent }),
      connect: (agent, enable) => invoke("mcp_connect", { agent, enable }),
    },
    native: {
      menu: (items, x, y) => invoke("native_menu", { items, x, y }),
      confirm: (request) => invoke("native_confirm", request),
    },
    markdown: {
      parsePaste: (request) => invoke("markdown_parse_paste", { request }),
    },
    onUpdateReady: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
  }
  Object.defineProperty(window, "__underleafUpdateReady", { value: (version) => listeners.forEach((l) => l(version)) })
  // Empty space marked data-app-drag moves the window like a title bar (WebKit has no app regions);
  // a double click zooms the editor window, as a title bar does. Controls and popovers opt out.
  const interactive = "button, a, input, textarea, select, label, summary, [contenteditable=''], [contenteditable='true'], [role='button'], [role='menuitem'], [role='tab'], [role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox'], [data-no-drag]"
  document.addEventListener("mousedown", (event) => {
    if (event.button !== 0 || event.defaultPrevented || !(event.target instanceof Element)) return
    if (!event.target.closest("[data-app-drag]") || event.target.closest(interactive)) return
    if (event.detail === 2) { if (location.pathname !== "/") invoke("plugin:window|toggle_maximize").catch(() => {}) }
    else invoke("plugin:window|start_dragging").catch(() => {})
  }, true)
  // The title is hidden on macOS but names the window in the Dock, taskbar and Window menu.
  let last
  const sync = () => {
    const page = document.title.trim()
    const title = !page || page.startsWith("Underleaf") || location.pathname === "/" ? "Underleaf" : page.replace(/\s+[·|–-]\s+Underleaf$/, "")
    if (title !== last) { last = title; invoke("set_title", { title }).catch(() => {}) }
  }
  const watch = () => { new MutationObserver(sync).observe(document.head, { subtree: true, childList: true, characterData: true }); sync() }
  if (document.head) watch(); else document.addEventListener("DOMContentLoaded", watch)
})()
