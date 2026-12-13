var __create = Object.create;
var __getProtoOf = Object.getPrototypeOf;
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
function __accessProp(key) {
  return this[key];
}
var __toESMCache_node;
var __toESMCache_esm;
var __toESM = (mod, isNodeMode, target) => {
  var canCache = mod != null && typeof mod === "object";
  if (canCache) {
    var cache = isNodeMode ? __toESMCache_node ??= new WeakMap : __toESMCache_esm ??= new WeakMap;
    var cached = cache.get(mod);
    if (cached)
      return cached;
  }
  target = mod != null ? __create(__getProtoOf(mod)) : {};
  const to = isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp(target, "default", { value: mod, enumerable: true }) : target;
  if (mod && typeof mod === "object" || typeof mod === "function") {
    for (let key of __getOwnPropNames(mod))
      if (!__hasOwnProp.call(to, key))
        __defProp(to, key, {
          get: __accessProp.bind(mod, key),
          enumerable: true
        });
  }
  if (canCache)
    cache.set(mod, to);
  return to;
};

// apps/desktop/src/main.ts
var import_node_fs3 = require("node:fs");
var import_node_path5 = __toESM(require("node:path"));
var import_electron6 = require("electron");

// apps/desktop/src/engine.ts
var import_node_child_process = require("node:child_process");
var import_node_fs = require("node:fs");
var import_node_path = __toESM(require("node:path"));
var import_node_readline = __toESM(require("node:readline"));
var import_electron = require("electron");
var MCP = process.platform === "win32" ? "underleaf-mcp.exe" : "underleaf-mcp";
function enginePath() {
  if (process.env.UNDERLEAF_ENGINE)
    return process.env.UNDERLEAF_ENGINE;
  const beside = import_node_path.default.join(import_node_path.default.dirname(process.execPath), MCP);
  if (import_electron.app.isPackaged || import_node_fs.existsSync(beside))
    return beside;
  const repo = import_node_path.default.resolve(import_electron.app.getAppPath(), "../..");
  for (const profile of ["release", "debug"]) {
    const built = import_node_path.default.join(repo, "target", profile, MCP);
    if (import_node_fs.existsSync(built))
      return built;
  }
  return MCP;
}

class Engine {
  child = null;
  next = 1;
  pending = new Map;
  listeners = new Set;
  onEmit(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  start() {
    if (this.child)
      return this.child;
    const child = import_node_child_process.spawn(enginePath(), ["engine"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: process.env });
    this.child = child;
    import_node_readline.default.createInterface({ input: child.stdout }).on("line", (line) => this.receive(line));
    child.stderr.on("data", (chunk) => process.stderr.write(chunk));
    const failAll = (message) => {
      if (this.child === child)
        this.child = null;
      for (const [, pending] of this.pending)
        pending.reject(message);
      this.pending.clear();
    };
    child.on("error", (error) => failAll(`The Underleaf engine could not start: ${error.message}`));
    child.on("exit", () => failAll("The Underleaf engine stopped. Try again."));
    return child;
  }
  receive(line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.emit) {
      for (const listener of this.listeners)
        listener(message.emit, message.payload);
      return;
    }
    const pending = typeof message.id === "number" ? this.pending.get(message.id) : undefined;
    if (!pending)
      return;
    if ("event" in message) {
      pending.onEvent?.(message.event);
      return;
    }
    this.pending.delete(message.id);
    if ("err" in message)
      pending.reject(message.err);
    else
      pending.resolve(message.ok ?? null);
  }
  call(cmd, args = {}, onEvent) {
    const child = this.start();
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onEvent });
      child.stdin.write(`${JSON.stringify({ id, cmd, args })}
`);
    });
  }
  stop() {
    this.child?.stdin.end();
    this.child = null;
  }
}
var engine = new Engine;

// apps/desktop/src/menu.ts
var import_electron2 = require("electron");
var SITE = "https://underleaf.xyz";
var mac = process.platform === "darwin";
var editorCommand = (command) => `window.underleafEditor && window.underleafEditor.run(${JSON.stringify(command)})`;
function buildMenu(state, a) {
  const item = (label, click, accelerator) => ({ label, click, accelerator });
  const page = (options) => mac ? options : { ...options, registerAccelerator: false };
  const editor = (label, command, accelerator) => item(label, () => a.run(editorCommand(command)), accelerator);
  const mark = (label, name, accelerator) => page(item(label, () => a.run(`window.underleafEditor && window.underleafEditor.mark(${JSON.stringify(name)})`), accelerator));
  const link = (label, target) => item(label, () => a.openLink(target.startsWith("/") ? `${SITE}${target}` : target));
  const recent = state.recent.length ? state.recent.map((doc) => item(doc.title.trim() || "Untitled", () => a.openRecent(doc.path))) : [{ label: "No Recent Documents", enabled: false }];
  const update = state.updateReady ? item(`Restart to Update to ${state.updateReady}`, a.restartToUpdate) : { label: state.checking ? "Checking for Updates…" : "Check for Updates…", enabled: !state.checking, click: a.checkForUpdates };
  const file = [
    item("New Document", a.newDocument, "CmdOrCtrl+N"),
    item("Open…", a.showLauncher, "CmdOrCtrl+O"),
    { label: "Open Recent", submenu: [...recent, { type: "separator" }, item("All Documents", a.showLauncher, "CmdOrCtrl+Shift+D")] },
    item("Import…", a.importDocument),
    { type: "separator" },
    mac ? { role: "close" } : item("Close Window", () => import_electron2.BrowserWindow.getFocusedWindow()?.close(), "CmdOrCtrl+W"),
    editor("Save", "editor.save", "CmdOrCtrl+S"),
    editor("Export as PDF…", "editor.export-pdf", "CmdOrCtrl+Shift+E"),
    editor("Print…", "editor.export-pdf", "CmdOrCtrl+P"),
    editor("Version History…", "editor.version-history", "CmdOrCtrl+Alt+Y"),
    ...mac ? [] : [{ type: "separator" }, item("Settings…", a.showSettings, "CmdOrCtrl+,"), update, { type: "separator" }, { role: "quit" }]
  ];
  const template = [
    ...mac ? [{
      label: "Underleaf",
      submenu: [
        { role: "about" },
        update,
        { type: "separator" },
        item("Settings…", a.showSettings, "CmdOrCtrl+,"),
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit" }
      ]
    }] : [],
    { label: "File", submenu: file },
    {
      label: "Edit",
      submenu: [
        page({ role: "undo" }),
        page({ role: "redo" }),
        { type: "separator" },
        page({ role: "cut" }),
        page({ role: "copy" }),
        page({ role: "paste" }),
        page({ role: "selectAll" }),
        { type: "separator" },
        page(editor("Find…", "editor.find", "CmdOrCtrl+F")),
        page(editor("Find Next", "editor.find-next", "CmdOrCtrl+G")),
        page(editor("Find Previous", "editor.find-previous", "CmdOrCtrl+Shift+G")),
        page(editor("Find and Replace…", "editor.find-replace", "CmdOrCtrl+Alt+F")),
        { type: "separator" },
        page(item("Command Menu…", () => a.run("window.dispatchEvent(new Event('underleaf:command-menu-open'))"), "CmdOrCtrl+K"))
      ]
    },
    {
      label: "Format",
      submenu: [
        mark("Bold", "bold", "CmdOrCtrl+B"),
        mark("Italic", "italic", "CmdOrCtrl+I"),
        mark("Underline", "underline", "CmdOrCtrl+U"),
        mark("Strikethrough", "strikethrough", "CmdOrCtrl+Shift+X"),
        mark("Code", "code", "CmdOrCtrl+E"),
        { type: "separator" },
        mark("Subscript", "subscript"),
        mark("Superscript", "superscript"),
        mark("Highlight", "highlight", "CmdOrCtrl+Shift+H")
      ]
    },
    {
      label: "View",
      submenu: [
        editor("Show or Hide Side Panel", "editor.toggle-page-settings", "CmdOrCtrl+Alt+P"),
        item("Zoom In", () => a.run("window.underleafZoom && window.underleafZoom.step(1)"), "CmdOrCtrl+="),
        item("Zoom Out", () => a.run("window.underleafZoom && window.underleafZoom.step(-1)"), "CmdOrCtrl+-"),
        item("Fit to Window", () => a.run("window.underleafZoom && window.underleafZoom.fit()"), "CmdOrCtrl+0"),
        { type: "separator" },
        item("Reload", () => import_electron2.BrowserWindow.getFocusedWindow()?.webContents.reload(), "CmdOrCtrl+R"),
        { role: "togglefullscreen" },
        ...process.env.UNDERLEAF_DEVTOOLS === "1" ? [{ role: "toggleDevTools" }] : []
      ]
    },
    { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }, ...mac ? [{ type: "separator" }, { role: "front" }] : []] },
    {
      role: "help",
      submenu: [
        item("Take the Tour", () => a.run("window.dispatchEvent(new Event('underleaf:take-tour'))")),
        { type: "separator" },
        link("Underleaf Help", "/help"),
        link("Release Notes", "/blog"),
        link("Privacy Policy", "/privacy"),
        link("Terms of Service", "/terms"),
        { type: "separator" },
        link("Contact Support", "mailto:support@underleaf.xyz"),
        link("Report an Issue", "https://github.com/underleafapp/underleaf/issues")
      ]
    }
  ];
  return import_electron2.Menu.buildFromTemplate(template);
}
function popupTemplate(items, choose) {
  const built = [];
  for (const row of items) {
    if (row.separator) {
      if (built.length > 0 && built[built.length - 1].type !== "separator")
        built.push({ type: "separator" });
      continue;
    }
    const label = row.label ?? "";
    if (row.items && row.items.length > 0) {
      built.push({ label, enabled: !row.disabled, submenu: popupTemplate(row.items, choose) });
      continue;
    }
    const id = row.id ?? label;
    built.push({
      label,
      enabled: !row.disabled,
      ...row.checked === undefined ? {} : { type: "checkbox", checked: row.checked },
      ...row.accelerator ? { accelerator: row.accelerator, registerAccelerator: false } : {},
      click: () => choose(id)
    });
  }
  if (built[built.length - 1]?.type === "separator")
    built.pop();
  return built;
}
function popupMenu(window, items, x, y) {
  return new Promise((resolve) => {
    let chosen = null;
    const menu = import_electron2.Menu.buildFromTemplate(popupTemplate(items, (id) => {
      chosen = id;
    }));
    const at = typeof x === "number" && typeof y === "number" ? { x: Math.round(x), y: Math.round(y) } : {};
    menu.popup({ window, ...at, callback: () => setTimeout(() => resolve(chosen), 0) });
  });
}
async function confirmDialog(window, request) {
  const { response } = await import_electron2.dialog.showMessageBox(window, {
    type: request.destructive ? "warning" : "question",
    message: request.title,
    detail: request.message,
    buttons: [request.confirm || "OK", "Cancel"],
    defaultId: request.destructive ? 1 : 0,
    cancelId: 1
  });
  return response === 0;
}

// apps/desktop/src/print.ts
var import_node_crypto = require("node:crypto");
var import_promises2 = require("node:fs/promises");
var import_node_path3 = __toESM(require("node:path"));
var import_electron4 = require("electron");

// apps/desktop/src/protocol.ts
var import_promises = require("node:fs/promises");
var import_node_path2 = __toESM(require("node:path"));
var import_electron3 = require("electron");
var SCHEME = "underleaf";
var BASE = `${SCHEME}://localhost`;
function registerScheme() {
  import_electron3.protocol.registerSchemesAsPrivileged([
    { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true } }
  ]);
}
function pagesDir() {
  if (process.env.UNDERLEAF_PAGES)
    return process.env.UNDERLEAF_PAGES;
  const inside = import_node_path2.default.join(import_electron3.app.getAppPath(), "dist");
  if (import_electron3.app.isPackaged)
    return inside;
  return import_node_path2.default.resolve(import_electron3.app.getAppPath(), "../../dist");
}
var TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
  ".heic": "image/heic",
  ".heif": "image/heif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".webmanifest": "application/manifest+json"
};
function typeOf(file) {
  return TYPES[import_node_path2.default.extname(file).toLowerCase()] ?? "application/octet-stream";
}
function respond(status, type, body, extra = {}) {
  return new Response(body, { status, headers: { "content-type": type, "cache-control": "no-cache", "x-content-type-options": "nosniff", ...extra } });
}
var notFound = () => respond(404, "text/plain; charset=utf-8", "Not found");
async function openFolders() {
  const paths = await engine.call("editor_open_paths").catch(() => []);
  return [...new Set(paths.map((p) => import_node_path2.default.dirname(p)))].sort();
}
async function documentAsset(relative) {
  const parts = relative.split("/");
  if (parts.some((part) => !part || part === "." || part === "..") || relative.includes("\\"))
    return notFound();
  for (const folder of await openFolders()) {
    const file = import_node_path2.default.join(folder, ...parts);
    try {
      return respond(200, typeOf(file), new Uint8Array(await import_promises.readFile(file)));
    } catch {}
  }
  return notFound();
}
var marker = null;
function localMarker() {
  marker ??= engine.call("telemetry_status").catch(() => ({ enabled: false, installId: undefined })).then((status) => {
    const value = status.enabled ? { apiVersion: 1, telemetry: { installId: status.installId, version: import_electron3.app.getVersion() } } : { apiVersion: 1 };
    return `<script>window.__UNDERLEAF_LOCAL__=${JSON.stringify(value).replace(/</g, "\\u003c")}</script>`;
  });
  return marker;
}
var shell = null;
async function pageShell() {
  shell ??= import_promises.readFile(import_node_path2.default.join(pagesDir(), "index.html"), "utf8");
  let html;
  try {
    html = await shell;
  } catch {
    shell = null;
    return respond(404, "text/plain; charset=utf-8", "The editor is not part of this build.");
  }
  const script = await localMarker();
  html = html.includes("<head>") ? html.replace("<head>", `<head>${script}`) : `${script}${html}`;
  return respond(200, "text/html; charset=utf-8", html);
}
function handleScheme() {
  import_electron3.protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    const segments = url.pathname.replace(/^\/+/, "").split("/").map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
    if (segments[0] === "live")
      return segments.length > 2 ? documentAsset(segments.slice(1).join("/")) : pageShell();
    const wanted = segments.join("/");
    if (wanted) {
      const root = pagesDir();
      const file = import_node_path2.default.join(root, ...wanted.split("/"));
      if (file.startsWith(root)) {
        try {
          const body = new Uint8Array(await import_promises.readFile(file));
          const cache = wanted.startsWith("assets/") ? { "cache-control": "public, max-age=31536000, immutable" } : {};
          return respond(200, typeOf(file), body, cache);
        } catch {}
      }
      if (segments[segments.length - 1]?.includes("."))
        return notFound();
    }
    return pageShell();
  });
}
function documentUrl(file) {
  return `${BASE}/live/${encodeURIComponent(`file:${file}`)}`;
}

// apps/desktop/src/print.ts
var jobs = new Map;
var printWindows = new Map;
function printJobFor(webContentsId) {
  const token = printWindows.get(webContentsId);
  return token ? jobs.get(token)?.request : undefined;
}
var LAYOUT_TIMEOUT_MS = 30000;
var WAIT_FOR_PAGES = `new Promise((resolve, reject) => {
  const started = Date.now()
  const tick = () => {
    if (typeof window.underleafPrintReady === "function") window.underleafPrintReady().then(resolve, (e) => reject(String(e)))
    else if (Date.now() - started > ${LAYOUT_TIMEOUT_MS}) reject("The document did not open for printing.")
    else setTimeout(tick, 50)
  }
  tick()
})`;
async function render(request) {
  const token = import_node_crypto.randomUUID();
  const job = { request };
  jobs.set(token, job);
  const window = new import_electron4.BrowserWindow({
    show: false,
    width: 1800,
    height: 1200,
    paintWhenInitiallyHidden: true,
    webPreferences: { preload: import_node_path3.default.join(import_electron4.app.getAppPath(), "build", "preload.cjs"), sandbox: true, contextIsolation: true, backgroundThrottling: false, offscreen: false }
  });
  printWindows.set(window.webContents.id, token);
  try {
    await window.loadURL(`${documentUrl(request.documentPath)}?print=${token}`);
    const layout = await withTimeout(window.webContents.executeJavaScript(WAIT_FOR_PAGES, true), LAYOUT_TIMEOUT_MS, "The pages took too long to lay out.");
    window.setContentSize(Math.ceil(layout.widthPx), Math.ceil(layout.heightPx));
    await new Promise((resolve) => setTimeout(resolve, 50));
    const pdf = await window.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      pageSize: { width: layout.widthPx / 96, height: layout.heightPx / 96 },
      generateDocumentOutline: true,
      generateTaggedPDF: true
    });
    if (process.env.UNDERLEAF_PRINT_DEBUG) {
      window.setContentSize(Math.ceil(layout.widthPx), Math.ceil(layout.heightPx * layout.pageCount));
      await new Promise((resolve) => setTimeout(resolve, 300));
      await import_promises2.writeFile(process.env.UNDERLEAF_PRINT_DEBUG, (await window.webContents.capturePage()).toPNG());
      window.setContentSize(Math.ceil(layout.widthPx), Math.ceil(layout.heightPx));
    }
    const image = await window.webContents.capturePage({ x: 0, y: 0, width: Math.floor(layout.widthPx), height: Math.floor(layout.heightPx) });
    job.pdf = pdf;
    job.timer = setTimeout(() => jobs.delete(token), 10 * 60 * 1000);
    return { token, pageCount: layout.pageCount, byteLength: pdf.byteLength, preview: image.resize({ width: 240 }).toDataURL() };
  } catch (error) {
    jobs.delete(token);
    throw error instanceof Error ? error.message : String(error);
  } finally {
    printWindows.delete(window.webContents.id);
    window.destroy();
  }
}
function fileName(title) {
  const stem = title.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/^\.+|\.+$/g, "").trim();
  return `${stem || "Untitled"}.pdf`;
}
async function save(owner, token) {
  const job = jobs.get(token);
  if (!job?.pdf)
    throw "The PDF is no longer ready. Export it again.";
  if (process.env.UNDERLEAF_SAVE_DIR) {
    await import_promises2.writeFile(import_node_path3.default.join(process.env.UNDERLEAF_SAVE_DIR, fileName(job.request.title)), job.pdf);
    jobs.delete(token);
    return true;
  }
  const options = { defaultPath: import_node_path3.default.join(import_electron4.app.getPath("documents"), fileName(job.request.title)), filters: [{ name: "PDF", extensions: ["pdf"] }] };
  const chosen = owner ? await import_electron4.dialog.showSaveDialog(owner, options) : await import_electron4.dialog.showSaveDialog(options);
  if (chosen.canceled || !chosen.filePath)
    return false;
  await import_promises2.writeFile(chosen.filePath, job.pdf);
  clearTimeout(job.timer);
  jobs.delete(token);
  return true;
}
function withTimeout(promise, ms, message) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then((value) => {
      clearTimeout(timer);
      resolve(value);
    }, (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

// apps/desktop/src/updater.ts
var import_node_child_process2 = require("node:child_process");
var import_node_crypto2 = require("node:crypto");
var import_node_fs2 = require("node:fs");
var import_node_path4 = __toESM(require("node:path"));
var import_node_stream = require("node:stream");
var import_promises3 = require("node:stream/promises");
var import_electron5 = require("electron");
var LATEST = process.env.UNDERLEAF_LATEST_RELEASE_URL ?? "https://api.github.com/repos/underleafapp/underleaf/releases/latest";
var RELEASES = (process.env.UNDERLEAF_RELEASES_URL ?? "https://github.com/underleafapp/underleaf/releases/download").replace(/\/+$/, "");
var FIRST_CHECK_MS = 30000;
var CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
function desktopAsset() {
  const arch = process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "x64" : process.arch;
  return `underleaf-desktop-${process.platform}-${arch}.${process.platform === "win32" ? "zip" : "tar.gz"}`;
}
function compareVersions(a, b) {
  const parse = (v) => {
    const [core, pre] = v.split(/-(.*)/s);
    return { parts: core.split(".").map((p) => Number.parseInt(p, 10) || 0), pre };
  };
  const l = parse(a);
  const r = parse(b);
  for (let i = 0;i < 3; i += 1) {
    const d = (l.parts[i] ?? 0) - (r.parts[i] ?? 0);
    if (d !== 0)
      return Math.sign(d);
  }
  if (!l.pre && !r.pre)
    return 0;
  if (!l.pre)
    return 1;
  if (!r.pre)
    return -1;
  const x = l.pre.split(".");
  const y = r.pre.split(".");
  for (let i = 0;i < Math.min(x.length, y.length); i += 1) {
    const m = Number(x[i]);
    const n = Number(y[i]);
    const d = Number.isFinite(m) && Number.isFinite(n) ? m - n : x[i].localeCompare(y[i]);
    if (d !== 0)
      return Math.sign(d);
  }
  return Math.sign(x.length - y.length);
}
function versionOf(tag) {
  const version = tag.replace(/^v/, "");
  return /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version) ? version : null;
}
function installRoot() {
  const exe = process.execPath;
  return process.platform === "darwin" ? import_node_path4.default.resolve(exe, "../../..") : import_node_path4.default.dirname(exe);
}
var staging = (root) => import_node_path4.default.join(import_node_path4.default.dirname(root), ".underleaf-update");
var previous = (root) => import_node_path4.default.join(import_node_path4.default.dirname(root), `.${import_node_path4.default.basename(root)}.old`);
function unavailableReason() {
  if (!import_electron5.app.isPackaged)
    return "Updates are only for the installed app.";
  if (process.env.UNDERLEAF_NO_AUTO_UPDATE === "1")
    return "Updates are turned off (UNDERLEAF_NO_AUTO_UPDATE).";
  const root = installRoot();
  if (process.platform === "darwin" && !root.endsWith(".app"))
    return "This copy of Underleaf is not an app bundle.";
  const probe = import_node_path4.default.join(import_node_path4.default.dirname(root), `.underleaf-write-test-${process.pid}`);
  try {
    import_node_fs2.writeFileSync(probe, "");
    import_node_fs2.rmSync(probe, { force: true });
    return null;
  } catch {
    return `Underleaf cannot write to ${import_node_path4.default.dirname(root)}; reinstall it with the install script to get updates.`;
  }
}
function cleanUp() {
  if (unavailableReason())
    return;
  const root = installRoot();
  import_node_fs2.rmSync(previous(root), { recursive: true, force: true });
  if (!ready)
    import_node_fs2.rmSync(staging(root), { recursive: true, force: true });
}
async function latestVersion() {
  const response = await fetch(LATEST, { headers: { Accept: "application/vnd.github+json", "User-Agent": "underleaf-updater" } });
  if (response.ok) {
    const body = await response.json();
    const version = versionOf(body.tag_name ?? "");
    if (version)
      return version;
  }
  const redirect = await fetch("https://github.com/underleafapp/underleaf/releases/latest", { redirect: "manual", headers: { "User-Agent": "underleaf-updater" } });
  const location = redirect.headers.get("location") ?? "";
  const version = versionOf(location.split("/tag/")[1] ?? "");
  if (!version)
    throw new Error(`GitHub answered ${response.status}.`);
  return version;
}
var ready = null;
async function checkForUpdate() {
  const reason = unavailableReason();
  if (reason)
    return { kind: "unavailable", reason };
  const latest = await latestVersion();
  if (ready?.version === latest)
    return { kind: "ready", version: latest };
  const current = import_electron5.app.getVersion();
  if (compareVersions(latest, current) <= 0)
    return { kind: "current", version: current };
  ready = { version: latest, unpacked: await stage(latest) };
  return { kind: "ready", version: latest };
}
async function stage(version) {
  const root = installRoot();
  const folder = staging(root);
  const asset = desktopAsset();
  import_node_fs2.rmSync(folder, { recursive: true, force: true });
  import_node_fs2.mkdirSync(folder, { recursive: true });
  try {
    const base = `${RELEASES}/v${version}`;
    const sums = await fetch(`${base}/SHA256SUMS`);
    if (!sums.ok)
      throw new Error(`No checksums for ${version} (${sums.status}).`);
    const expected = (await sums.text()).split(`
`).map((line) => line.trim().split(/\s+/)).find(([, name]) => name === asset || name === `*${asset}`)?.[0]?.toLowerCase();
    if (!expected)
      throw new Error(`The ${version} release has no ${asset}.`);
    const archive = import_node_path4.default.join(folder, asset);
    const response = await fetch(`${base}/${asset}`);
    if (!response.ok || !response.body)
      throw new Error(`Could not download ${asset} (${response.status}).`);
    const hash = import_node_crypto2.createHash("sha256");
    const body = import_node_stream.Readable.fromWeb(response.body);
    body.on("data", (chunk) => hash.update(chunk));
    await import_promises3.pipeline(body, import_node_fs2.createWriteStream(archive));
    if (hash.digest("hex") !== expected)
      throw new Error(`${asset} does not match its checksum.`);
    const tar = process.platform === "win32" ? import_node_path4.default.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
    const unpack = import_node_child_process2.spawnSync(tar, [process.platform === "win32" ? "-xf" : "-xzf", archive, "-C", folder]);
    if (unpack.status !== 0)
      throw new Error(`Could not unpack ${asset}.`);
    import_node_fs2.rmSync(archive, { force: true });
    const unpacked = import_node_path4.default.join(folder, import_node_path4.default.basename(root));
    const exe = import_node_path4.default.basename(process.execPath);
    const binary = process.platform === "darwin" ? import_node_path4.default.join(unpacked, "Contents", "MacOS", exe) : import_node_path4.default.join(unpacked, exe);
    if (!import_node_fs2.existsSync(binary))
      throw new Error(`${asset} does not hold ${import_node_path4.default.relative(folder, binary)}.`);
    return unpacked;
  } catch (error) {
    import_node_fs2.rmSync(folder, { recursive: true, force: true });
    throw error;
  }
}
function updateReady() {
  return ready?.version ?? null;
}
function applyOnQuit(relaunch) {
  if (!ready || !import_node_fs2.existsSync(ready.unpacked))
    return;
  const root = installRoot();
  const old = previous(root);
  const exe = process.platform === "darwin" ? root : import_node_path4.default.join(root, import_node_path4.default.basename(process.execPath));
  if (process.platform === "win32") {
    const q = (p) => `'${p.replace(/'/g, "''")}'`;
    const script = import_node_path4.default.join(import_electron5.app.getPath("temp"), `underleaf-update-${process.pid}.ps1`);
    const lines = [
      "$ErrorActionPreference = 'Stop'",
      `Wait-Process -Id ${process.pid} -ErrorAction SilentlyContinue`,
      `$root = ${q(root)}; $old = ${q(old)}; $new = ${q(ready.unpacked)}`,
      "if (Test-Path $old) { Remove-Item $old -Recurse -Force }",
      "for ($try = 0; $try -lt 40; $try++) { try { Move-Item $root $old; break } catch { Start-Sleep -Milliseconds 250 } }",
      "if (Test-Path $root) { exit 1 }",
      "try { Move-Item $new $root } catch { Move-Item $old $root; exit 1 }",
      "Remove-Item $old -Recurse -Force -ErrorAction SilentlyContinue",
      `Remove-Item ${q(staging(root))} -Recurse -Force -ErrorAction SilentlyContinue`,
      ...relaunch ? [`Start-Process ${q(exe)}`] : [],
      `Remove-Item ${q(script)} -Force -ErrorAction SilentlyContinue`
    ];
    import_node_fs2.writeFileSync(script, lines.join(`\r
`));
    import_node_child_process2.spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", script], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } else {
    const q = (p) => `'${p.replace(/'/g, `'\\''`)}'`;
    const open = process.platform === "darwin" ? `open ${q(root)}` : `${q(exe)} >/dev/null 2>&1 &`;
    const script = [
      `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.2; done`,
      `rm -rf ${q(old)}`,
      `mv ${q(root)} ${q(old)} || exit 1`,
      `if ! mv ${q(ready.unpacked)} ${q(root)}; then mv ${q(old)} ${q(root)}; exit 1; fi`,
      `rm -rf ${q(old)} ${q(staging(root))}`,
      ...relaunch ? [open] : []
    ].join(`
`);
    import_node_child_process2.spawn("/bin/sh", ["-c", script], { detached: true, stdio: "ignore" }).unref();
  }
  ready = null;
}

// apps/desktop/src/main.ts
var LAUNCHER_SIZE = { width: 880, height: 540 };
var SETTINGS_SIZE = { width: 560, height: 440 };
var EDITOR_SIZE = { width: 1280, height: 860 };
var EDITOR_MIN = { width: 720, height: 480 };
var DOCUMENT_EXTENSIONS = [".uleaf", ".underleaf"];
var mac2 = process.platform === "darwin";
if (process.platform === "linux")
  import_electron6.app.commandLine.appendSwitch("no-sandbox");
if (process.env.UNDERLEAF_USER_DATA)
  import_electron6.app.setPath("userData", import_node_path5.default.resolve(process.env.UNDERLEAF_USER_DATA, "chromium"));
registerScheme();
var launcher = null;
var settings = null;
var editors = new Map;
var menuState = { updateReady: null, checking: false, recent: [] };
var pending = [];
var ready2 = false;
var isDocumentFile = (file) => DOCUMENT_EXTENSIONS.includes(import_node_path5.default.extname(file).toLowerCase());
function background() {
  return import_electron6.nativeTheme.shouldUseDarkColors ? "#151515" : "#f6f6f6";
}
var boundsFile = () => import_node_path5.default.join(import_electron6.app.getPath("userData"), "window-bounds.json");
var savedBounds = {};
try {
  savedBounds = JSON.parse(import_node_fs3.readFileSync(boundsFile(), "utf8"));
} catch {
  savedBounds = {};
}
function rememberBounds(key, window) {
  if (window.isDestroyed() || window.isFullScreen() || window.isMaximized())
    return;
  savedBounds[key] = window.getBounds();
  try {
    import_node_fs3.mkdirSync(import_node_path5.default.dirname(boundsFile()), { recursive: true });
    import_node_fs3.writeFileSync(boundsFile(), JSON.stringify(savedBounds));
  } catch {}
}
function makeWindow(options) {
  const window = new import_electron6.BrowserWindow({
    title: "Underleaf",
    show: false,
    backgroundColor: background(),
    ...mac2 ? { titleBarStyle: "hidden", trafficLightPosition: { x: 18, y: 18 } } : { autoHideMenuBar: false },
    webPreferences: {
      preload: import_node_path5.default.join(import_electron6.app.getAppPath(), "build", "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      spellcheck: true,
      backgroundThrottling: false
    },
    ...options
  });
  const contents = window.webContents;
  contents.on("preload-error", (_event, file, error) => console.error(`preload ${file}: ${error.stack ?? error.message}`));
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(BASE))
      contents.loadURL(url);
    else
      openOutside(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    if (url.startsWith(BASE))
      return;
    event.preventDefault();
    openOutside(url);
  });
  window.on("page-title-updated", (event, title) => {
    event.preventDefault();
    const page = title.trim();
    const pathname = new URL(contents.getURL() || BASE).pathname;
    window.setTitle(!page || page.startsWith("Underleaf") || pathname === "/" ? "Underleaf" : page.replace(/\s+[·|–-]\s+Underleaf$/, ""));
  });
  contents.on("did-finish-load", () => {
    refreshRecent();
    if (menuState.updateReady)
      contents.send("underleaf:emit", "update-ready", menuState.updateReady);
  });
  window.once("ready-to-show", () => window.show());
  return window;
}
function openOutside(url) {
  if (/^(https?|mailto):/i.test(url))
    import_electron6.shell.openExternal(url);
}
function showLauncher() {
  if (launcher && !launcher.isDestroyed()) {
    if (launcher.isMinimized())
      launcher.restore();
    launcher.focus();
    return;
  }
  launcher = makeWindow({ ...LAUNCHER_SIZE, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, center: true });
  launcher.on("closed", () => {
    launcher = null;
  });
  launcher.loadURL(`${BASE}/`);
}
function showSettings(section) {
  const known = section && ["general", "agents", "help", "about"].includes(section) ? section : undefined;
  const address = `${BASE}/settings${known ? `?section=${known}` : ""}`;
  if (settings && !settings.isDestroyed()) {
    if (known)
      settings.loadURL(address);
    settings.show();
    settings.focus();
    return;
  }
  settings = makeWindow({ ...SETTINGS_SIZE, title: "Settings", resizable: false, maximizable: false, fullscreenable: false, center: true });
  settings.on("closed", () => {
    settings = null;
  });
  settings.loadURL(address);
}
function documentKey(url) {
  try {
    return decodeURIComponent(new URL(url, BASE).pathname);
  } catch {
    return url;
  }
}
function openEditor(url) {
  const address = url.startsWith("/") ? `${BASE}${url}` : url;
  if (!address.startsWith(BASE))
    throw "Not a document of this app.";
  const key = documentKey(address);
  let window = editors.get(key);
  if (!window || window.isDestroyed()) {
    const bounds = savedBounds[key];
    window = makeWindow({ ...EDITOR_SIZE, minWidth: EDITOR_MIN.width, minHeight: EDITOR_MIN.height, ...bounds ?? { center: true } });
    const opened = window;
    editors.set(key, opened);
    opened.on("close", () => rememberBounds(key, opened));
    opened.on("closed", () => {
      if (editors.get(key) === opened)
        editors.delete(key);
    });
    opened.on("enter-full-screen", () => void opened.webContents.executeJavaScript("document.documentElement.classList.add('mac-fullscreen')").catch(() => {}));
    opened.on("leave-full-screen", () => void opened.webContents.executeJavaScript("document.documentElement.classList.remove('mac-fullscreen')").catch(() => {}));
    opened.loadURL(address);
  }
  if (window.isMinimized())
    window.restore();
  window.focus();
  if (launcher && !launcher.isDestroyed())
    launcher.close();
}
function focusedWindow() {
  return import_electron6.BrowserWindow.getFocusedWindow() ?? [...editors.values()][0] ?? launcher;
}
function run(script) {
  focusedWindow()?.webContents.executeJavaScript(script).catch(() => {});
}
function errorBox(title, message) {
  import_electron6.dialog.showMessageBox({ type: "error", message: title, detail: String(message) });
}
async function openDocumentFile(file) {
  try {
    const { url } = await engine.call("library_import_file", { file });
    openEditor(url);
  } catch (error) {
    errorBox("Underleaf could not open this file", error);
  }
}
async function newDocument() {
  try {
    const { url } = await engine.call("library_create", { title: "Untitled" });
    openEditor(url);
  } catch (error) {
    errorBox("Underleaf could not make a document", error);
  }
}
async function importDocument() {
  const owner = focusedWindow();
  const options = { title: "Import a document", properties: ["openFile"], filters: [{ name: "Underleaf documents", extensions: ["uleaf", "underleaf"] }] };
  const chosen = owner ? await import_electron6.dialog.showOpenDialog(owner, options) : await import_electron6.dialog.showOpenDialog(options);
  if (!chosen.canceled && chosen.filePaths[0])
    await openDocumentFile(chosen.filePaths[0]);
}
async function refreshRecent() {
  const recent = await engine.call("library_recent", { limit: 10 }).catch(() => []);
  if (JSON.stringify(recent) === JSON.stringify(menuState.recent))
    return;
  menuState.recent = recent;
  rebuildMenu();
}
function rebuildMenu() {
  import_electron6.Menu.setApplicationMenu(buildMenu(menuState, {
    newDocument: () => void newDocument(),
    importDocument: () => void importDocument(),
    showLauncher,
    showSettings: () => showSettings(),
    openRecent: (file) => void engine.call("library_open", { path: file }).then(({ url }) => openEditor(url), (error) => errorBox("Underleaf could not open this document", error)),
    openLink: openOutside,
    checkForUpdates: () => void checkForUpdates(true),
    restartToUpdate,
    run
  }));
}
async function checkForUpdates(interactive) {
  if (menuState.checking)
    return;
  menuState.checking = true;
  rebuildMenu();
  try {
    const result = await checkForUpdate();
    if (result.kind === "ready") {
      menuState.updateReady = result.version;
      for (const window of import_electron6.BrowserWindow.getAllWindows())
        window.webContents.send("underleaf:emit", "update-ready", result.version);
      if (import_electron6.Notification.isSupported())
        new import_electron6.Notification({ title: "Underleaf update ready", body: `Restart Underleaf to use version ${result.version}.` }).show();
    } else if (interactive) {
      await import_electron6.dialog.showMessageBox({ message: result.kind === "current" ? `Underleaf ${result.version} is the newest version.` : result.reason, title: "Updates" });
    }
  } catch (error) {
    if (interactive)
      errorBox("Underleaf could not update", error instanceof Error ? error.message : error);
  } finally {
    menuState.checking = false;
    rebuildMenu();
  }
}
var restarting = false;
function restartToUpdate() {
  if (!updateReady())
    return;
  restarting = true;
  import_electron6.app.quit();
}
var ENGINE_COMMANDS = new Set([
  "editor_save",
  "editor_save_delta",
  "editor_compare_version",
  "editor_versions",
  "editor_version",
  "editor_checkpoint",
  "editor_chats",
  "editor_save_chats",
  "markdown_parse_paste",
  "library_list",
  "library_preview",
  "library_templates",
  "library_create",
  "library_open",
  "library_rename",
  "library_duplicate",
  "library_trash",
  "library_restore",
  "library_delete",
  "agents_list",
  "agents_cancel",
  "agents_approve",
  "agents_setup_cancel",
  "inline_ai",
  "mcp_status",
  "mcp_connect"
]);
async function answer(sender, cmd, args) {
  const window = import_electron6.BrowserWindow.fromWebContents(sender);
  const printing = printJobFor(sender.id);
  if (printing) {
    if (cmd === "editor_open")
      return { document: printing.document, fileDigest: "" };
    if (cmd === "editor_save" || cmd === "editor_save_delta")
      return { fileDigest: "", merged: null, keptEditorBlocks: [], written: false };
    if (cmd === "editor_close" || cmd === "editor_chats")
      return null;
  }
  switch (cmd) {
    case "editor_open": {
      const opened = await engine.call("editor_open", args);
      refreshRecent();
      return opened;
    }
    case "editor_close":
      if ([...editors.values()].filter((w) => !w.isDestroyed() && documentKey(w.webContents.getURL()).includes(String(args.path))).length > 1)
        return null;
      return engine.call("editor_close", args);
    case "editor_upload":
    case "library_import":
      return engine.call(cmd, { ...args, bytes: Buffer.from(args.bytes).toString("base64") });
    case "library_export": {
      const packed = await engine.call("library_export", args);
      const options = { defaultPath: import_node_path5.default.join(import_electron6.app.getPath("documents"), packed.name), filters: [{ name: "Underleaf document", extensions: ["uleaf"] }] };
      const chosen = window ? await import_electron6.dialog.showSaveDialog(window, options) : await import_electron6.dialog.showSaveDialog(options);
      if (chosen.canceled || !chosen.filePath)
        return false;
      import_node_fs3.writeFileSync(chosen.filePath, Buffer.from(packed.bytes, "base64"));
      return true;
    }
    case "agents_run":
    case "agents_setup": {
      const id = args.__stream;
      const { __stream: _, ...rest } = args;
      return engine.call(cmd, rest, (event) => {
        if (!sender.isDestroyed())
          sender.send("underleaf:stream", id, event);
      });
    }
    case "pdf_render":
      return render(args.request);
    case "pdf_save":
      return save(window, String(args.token));
    case "open_editor":
      return openEditor(String(args.url));
    case "open_settings":
      return showSettings(args.section);
    case "set_window_look": {
      const theme = String(args.theme);
      import_electron6.nativeTheme.themeSource = theme === "light" || theme === "dark" ? theme : "system";
      for (const w of import_electron6.BrowserWindow.getAllWindows())
        w.setBackgroundColor(background());
      return null;
    }
    case "restart_to_update":
      return restartToUpdate();
    case "close_window":
      return window?.close();
    case "native_menu":
      return window ? popupMenu(window, args.items, args.x, args.y) : null;
    case "native_confirm":
      return window ? confirmDialog(window, args.request) : false;
    default:
      if (ENGINE_COMMANDS.has(cmd))
        return engine.call(cmd, args);
      throw `Unknown command "${cmd}".`;
  }
}
import_electron6.ipcMain.handle("underleaf", async (event, cmd, args) => {
  try {
    return { ok: await answer(event.sender, cmd, args ?? {}) ?? null };
  } catch (error) {
    return { err: typeof error === "string" ? error : error instanceof Error ? error.message : String(error) };
  }
});
import_electron6.ipcMain.on("underleaf:version", (event) => {
  event.returnValue = import_electron6.app.getVersion();
});
engine.onEmit((name, payload) => {
  for (const window of import_electron6.BrowserWindow.getAllWindows())
    if (!window.webContents.isDestroyed())
      window.webContents.send("underleaf:emit", name, payload);
});
if (!import_electron6.app.requestSingleInstanceLock()) {
  import_electron6.app.exit(0);
} else {
  import_electron6.app.on("second-instance", (_event, argv, cwd) => {
    for (const file of argv.slice(1).filter((a) => !a.startsWith("-") && isDocumentFile(a)))
      openDocumentFile(import_node_path5.default.resolve(cwd, file));
    const window = focusedWindow();
    if (window) {
      if (window.isMinimized())
        window.restore();
      window.focus();
    }
  });
  import_electron6.app.on("open-file", (event, file) => {
    event.preventDefault();
    if (ready2)
      openDocumentFile(file);
    else
      pending.push(file);
  });
  for (const file of process.argv.slice(1).filter((a) => !a.startsWith("-") && isDocumentFile(a) && import_node_fs3.existsSync(a)))
    pending.push(import_node_path5.default.resolve(file));
  import_electron6.app.whenReady().then(() => {
    handleScheme();
    rebuildMenu();
    import_electron6.nativeTheme.on("updated", () => {
      for (const w of import_electron6.BrowserWindow.getAllWindows())
        w.setBackgroundColor(background());
    });
    if (process.env.UNDERLEAF_OPEN)
      openEditor(documentUrl(import_node_path5.default.resolve(process.env.UNDERLEAF_OPEN)));
    else
      showLauncher();
    ready2 = true;
    for (const file of pending.splice(0))
      openDocumentFile(file);
    engine.call("ping").catch(() => {});
    cleanUp();
    if (!unavailableReason()) {
      setTimeout(() => {
        checkForUpdates(false);
        setInterval(() => void checkForUpdates(false), CHECK_EVERY_MS);
      }, FIRST_CHECK_MS);
    }
  });
  import_electron6.app.on("activate", () => {
    if (import_electron6.BrowserWindow.getAllWindows().filter((w) => w.isVisible()).length === 0)
      showLauncher();
  });
  import_electron6.app.on("window-all-closed", () => {
    if (!mac2)
      import_electron6.app.quit();
  });
  import_electron6.app.on("before-quit", () => {
    applyOnQuit(restarting);
  });
  import_electron6.app.on("will-quit", () => engine.stop());
}
