// apps/desktop/src/preload.ts
var import_electron = require("electron");
var invoke = (cmd, args = {}) => import_electron.ipcRenderer.invoke("underleaf", cmd, args).then((answer) => {
  if ("err" in answer)
    throw answer.err;
  return answer.ok;
});
var nextStream = 1;
var streams = new Map;
import_electron.ipcRenderer.on("underleaf:stream", (_event, id, payload) => streams.get(id)?.(payload));
var stream = (cmd, args, onEvent) => {
  const id = nextStream++;
  streams.set(id, onEvent);
  return invoke(cmd, { ...args, __stream: id }).finally(() => streams.delete(id));
};
var listeners = new Map;
import_electron.ipcRenderer.on("underleaf:emit", (_event, name, payload) => listeners.get(name)?.forEach((listener) => listener(payload)));
var listen = (name, listener) => {
  if (!listeners.has(name))
    listeners.set(name, new Set);
  listeners.get(name).add(listener);
  return () => listeners.get(name)?.delete(listener);
};
var platform = process.platform;
var print = new URLSearchParams(location.search).get("print");
import_electron.contextBridge.exposeInMainWorld("__UNDERLEAF_APP__", {
  version: 4,
  appVersion: import_electron.ipcRenderer.sendSync("underleaf:version"),
  shell: "electron",
  platform,
  titlebar: platform === "darwin" ? { height: 52, inset: 84 } : null,
  print: print ? true : undefined,
  setWindowMode: () => Promise.resolve(),
  openEditor: (url) => invoke("open_editor", { url }),
  openSettings: (section) => invoke("open_settings", { section }),
  setWindowLook: (material, theme) => invoke("set_window_look", { material, theme }),
  restartToUpdate: () => invoke("restart_to_update"),
  closeWindow: () => invoke("close_window"),
  pdf: {
    render: (request) => invoke("pdf_render", { request }),
    save: (token) => invoke("pdf_save", { token })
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
    upload: (path, key, contentType, bytes) => invoke("editor_upload", { path, key, contentType, bytes: new Uint8Array(bytes) }),
    onChanged: (listener) => listen("editor-changed", listener)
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
    import: (bytes) => invoke("library_import", { bytes }),
    export: (path) => invoke("library_export", { path })
  },
  agents: {
    list: () => invoke("agents_list"),
    run: (request, onEvent) => stream("agents_run", { request }, onEvent),
    cancel: (sessionId) => invoke("agents_cancel", { sessionId }),
    approve: (id, allow) => invoke("agents_approve", { id, allow }),
    onApproval: (listener) => {
      const stopOpen = listen("agents-approval", (payload) => listener({ type: "ask", ...payload }));
      const stopClosed = listen("agents-approval-closed", (payload) => listener({ type: "closed", ...payload }));
      return () => {
        stopOpen();
        stopClosed();
      };
    },
    setup: (agent, login, onEvent) => stream("agents_setup", { agent, login }, onEvent),
    cancelSetup: (agent) => invoke("agents_setup_cancel", { agent }),
    inlineAi: (request) => invoke("inline_ai", { request })
  },
  mcp: {
    status: (agent) => invoke("mcp_status", { agent }),
    connect: (agent, enable) => invoke("mcp_connect", { agent, enable })
  },
  native: {
    menu: (items, x, y) => invoke("native_menu", { items, x, y }),
    confirm: (request) => invoke("native_confirm", { request })
  },
  markdown: {
    parsePaste: (request) => invoke("markdown_parse_paste", { request })
  },
  onUpdateReady: (listener) => listen("update-ready", listener)
});
var DRAG_CSS = `
[data-app-drag] { -webkit-app-region: drag; }
[data-app-drag] :is(button, a, input, textarea, select, label, summary, [contenteditable=''], [contenteditable='true'], [role='button'], [role='menuitem'], [role='tab'], [role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox'], [data-no-drag]) { -webkit-app-region: no-drag; }
`;
window.addEventListener("DOMContentLoaded", () => {
  if (print)
    return;
  const style = document.createElement("style");
  style.textContent = DRAG_CSS;
  document.head.appendChild(style);
});
