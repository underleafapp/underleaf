import { describe, it, expect } from "vitest"
import path from "node:path"
import {
  checkForUpdates,
  installUpdate,
  setMenuState,
  notify,
  setExportProgress,
  setAgentBadge,
  normalizeAccentColor,
  DEFAULT_ACCENT,
  saveFileDialog,
  resizeTerminal,
  openExternal,
  listDirectory,
  readUnderleafFile,
  writeUnderleafFile,
} from "./commands.ts"
import { makeCtx } from "./commands-test-harness.ts"

describe("updater commands", () => {
  it("checkForUpdates returns available=false when no update info", async () => {
    const ctx = makeCtx()
    ctx.updater.checkForUpdates.mockResolvedValue(null)
    await expect(checkForUpdates(ctx)).resolves.toEqual({ available: false, version: null })
  })

  it("checkForUpdates reports available with the version", async () => {
    const ctx = makeCtx()
    ctx.updater.checkForUpdates.mockResolvedValue({ version: "0.1.5" })
    await expect(checkForUpdates(ctx)).resolves.toEqual({ available: true, version: "0.1.5" })
  })

  it("checkForUpdates handles a missing version", async () => {
    const ctx = makeCtx()
    ctx.updater.checkForUpdates.mockResolvedValue({ version: null })
    await expect(checkForUpdates(ctx)).resolves.toEqual({ available: true, version: null })
  })

  it("checkForUpdates wraps updater errors", async () => {
    const ctx = makeCtx()
    ctx.updater.checkForUpdates.mockRejectedValue(new Error("no feed"))
    await expect(checkForUpdates(ctx)).rejects.toThrow("Failed to check for updates: no feed")
  })

  it("installUpdate downloads and installs", async () => {
    const ctx = makeCtx()
    await installUpdate(ctx)
    expect(ctx.updater.downloadAndInstall).toHaveBeenCalled()
  })

  it("installUpdate wraps updater errors", async () => {
    const ctx = makeCtx()
    ctx.updater.downloadAndInstall.mockRejectedValue(new Error("download failed"))
    await expect(installUpdate(ctx)).rejects.toThrow("Failed to install update: download failed")
  })
})

describe("setMenuState", () => {
  it("applies every entry in the state map", () => {
    const ctx = makeCtx()
    setMenuState(ctx, { state: { "page-numbers": true, "header": false, "theme-dark": true } })
    expect(ctx.menu.setChecked).toHaveBeenCalledTimes(3)
    expect(ctx.menu.setChecked).toHaveBeenCalledWith("page-numbers", true)
    expect(ctx.menu.setChecked).toHaveBeenCalledWith("header", false)
    expect(ctx.menu.setChecked).toHaveBeenCalledWith("theme-dark", true)
  })

  it("rejects a missing, non-object, or array state", () => {
    for (const args of [undefined, {}, { state: undefined }, { state: 42 }, { state: ["page-numbers"] }]) {
      const ctx = makeCtx()
      expect(() => setMenuState(ctx, args)).toThrow('Missing or invalid "state" argument')
      expect(ctx.menu.setChecked).not.toHaveBeenCalled()
    }
  })

  it("rejects empty item ids and non-boolean values", () => {
    const ctx = makeCtx()
    expect(() => setMenuState(ctx, { state: { "": true } })).toThrow("empty item id")
    expect(() => setMenuState(ctx, { state: { "page-numbers": "yes" } })).toThrow(
      'Menu item "page-numbers" must be a boolean',
    )
    expect(ctx.menu.setChecked).not.toHaveBeenCalled()
  })

  it("rejects unreasonably large state maps", () => {
    const ctx = makeCtx()
    const state: Record<string, boolean> = {}
    for (let i = 0; i < 65; i++) state[`item-${i}`] = true
    expect(() => setMenuState(ctx, { state })).toThrow("Too many menu state entries")
    expect(ctx.menu.setChecked).not.toHaveBeenCalled()
  })

  it("forwards ids the menu does not know; the menu port ignores them", () => {
    const ctx = makeCtx()
    setMenuState(ctx, { state: { "bogus-id": true } })
    expect(ctx.menu.setChecked).toHaveBeenCalledWith("bogus-id", true)
  })
})

describe("notify", () => {
  it("shows a trimmed title and body", () => {
    const ctx = makeCtx()
    notify(ctx, { title: "  Export complete  ", body: " PDF downloaded. " })
    expect(ctx.notifier.show).toHaveBeenCalledWith("Export complete", "PDF downloaded.")
  })

  it("caps title and body length", () => {
    const ctx = makeCtx()
    notify(ctx, { title: "t".repeat(100), body: "b".repeat(300) })
    expect(ctx.notifier.show).toHaveBeenCalledWith("t".repeat(64), "b".repeat(256))
  })

  it("rejects missing, empty, or non-string title and body", () => {
    for (const args of [
      undefined,
      {},
      { title: "" },
      { title: "  " },
      { title: 42, body: "x" },
      { title: "t", body: "" },
      { title: "t", body: null },
    ]) {
      const ctx = makeCtx()
      expect(() => notify(ctx, args)).toThrow('Missing or invalid')
      expect(ctx.notifier.show).not.toHaveBeenCalled()
    }
  })
})

describe("setExportProgress", () => {
  it("routes active=true and active=false", () => {
    const ctx = makeCtx()
    setExportProgress(ctx, { active: true })
    expect(ctx.window.setExportProgress).toHaveBeenCalledWith(true)
    setExportProgress(ctx, { active: false })
    expect(ctx.window.setExportProgress).toHaveBeenCalledWith(false)
  })

  it("rejects a missing or non-boolean active flag", () => {
    for (const args of [undefined, {}, { active: "yes" }, { active: 1 }]) {
      const ctx = makeCtx()
      expect(() => setExportProgress(ctx, args)).toThrow('Missing or invalid "active" argument')
      expect(ctx.window.setExportProgress).not.toHaveBeenCalled()
    }
  })
})

describe("setAgentBadge", () => {
  it("routes a non-negative integer count", () => {
    const ctx = makeCtx()
    setAgentBadge(ctx, { count: 0 })
    expect(ctx.window.setAgentBadge).toHaveBeenCalledWith(0)
    setAgentBadge(ctx, { count: 12 })
    expect(ctx.window.setAgentBadge).toHaveBeenCalledWith(12)
  })

  it("rejects negative, fractional, missing, and non-number counts", () => {
    for (const args of [undefined, {}, { count: -1 }, { count: 1.5 }, { count: "3" }, { count: Number.NaN }]) {
      const ctx = makeCtx()
      expect(() => setAgentBadge(ctx, args)).toThrow(
        'Missing or invalid "count" argument (expected a non-negative integer)',
      )
      expect(ctx.window.setAgentBadge).not.toHaveBeenCalled()
    }
  })
})

describe("normalizeAccentColor", () => {
  it("passes through a canonical #RRGGBB value", () => {
    expect(normalizeAccentColor("#007AFF")).toBe("#007aff")
    expect(normalizeAccentColor("#1d9bf0")).toBe("#1d9bf0")
  })

  it("expands 3-digit hex values", () => {
    expect(normalizeAccentColor("#0af")).toBe("#00aaff")
    expect(normalizeAccentColor("#F80")).toBe("#ff8800")
  })

  it("strips the alpha channel from 8-digit hex values", () => {
    expect(normalizeAccentColor("#007affff")).toBe("#007aff")
    expect(normalizeAccentColor("#007AFF80")).toBe("#007aff")
  })

  it("accepts whitespace around the value", () => {
    expect(normalizeAccentColor("  #0a84ff  ")).toBe("#0a84ff")
  })

  it("falls back to the default for malformed input", () => {
    for (const input of [
      undefined,
      null,
      true,
      false,
      42,
      "",
      "#12345",
      "123456",
      "#gggggg",
      "007aff",
      "#007aff80ff",
    ]) {
      expect(normalizeAccentColor(input)).toBe(DEFAULT_ACCENT)
    }
  })
})

describe("saveFileDialog default name hardening", () => {
  it("strips directory separators from the default name", async () => {
    const ctx = makeCtx()
    ctx.dialogs.showSaveDialog.mockResolvedValue("/x/y.underleaf")
    await saveFileDialog(ctx, { defaultName: "../../evil.underleaf" })
    expect(ctx.dialogs.showSaveDialog).toHaveBeenCalledWith(
      path.join("/Documents", "Underleaf", "evil.underleaf"),
    )
  })

  it("falls back for traversal-only default names", async () => {
    for (const bad of ["..", ".", "../..", "a/.."]) {
      const ctx = makeCtx()
      ctx.dialogs.showSaveDialog.mockResolvedValue("/x/y.underleaf")
      await saveFileDialog(ctx, { defaultName: bad })
      expect(ctx.dialogs.showSaveDialog).toHaveBeenCalledWith(
        path.join("/Documents", "Underleaf", "Untitled.underleaf"),
      )
    }
  })

  it("falls back for empty and non-string default names", async () => {
    for (const bad of ["", "   ", 42, null, undefined, ["x"]]) {
      const ctx = makeCtx()
      ctx.dialogs.showSaveDialog.mockResolvedValue("/x/y.underleaf")
      await saveFileDialog(ctx, { defaultName: bad })
      expect(ctx.dialogs.showSaveDialog).toHaveBeenCalledWith(
        path.join("/Documents", "Underleaf", "Untitled.underleaf"),
      )
    }
  })

  it("keeps the basename of nested default names", async () => {
    const ctx = makeCtx()
    ctx.dialogs.showSaveDialog.mockResolvedValue("/x/y.underleaf")
    await saveFileDialog(ctx, { defaultName: "reports/Q4 Draft.underleaf" })
    expect(ctx.dialogs.showSaveDialog).toHaveBeenCalledWith(
      path.join("/Documents", "Underleaf", "Q4 Draft.underleaf"),
    )
  })
})

describe("resizeTerminal adversarial bounds", () => {
  it("falls back to defaults for non-finite dimensions", () => {
    for (const cols of [Infinity, -Infinity, NaN]) {
      const ctx = makeCtx()
      resizeTerminal(ctx, { cols, rows: 24 })
      expect(ctx.pty.resize).toHaveBeenCalledWith(80, 24)
    }
    const ctx = makeCtx()
    resizeTerminal(ctx, { cols: 80, rows: Number.POSITIVE_INFINITY })
    expect(ctx.pty.resize).toHaveBeenCalledWith(80, 24)
  })

  it("caps dimensions at the maximum", () => {
    const ctx = makeCtx()
    resizeTerminal(ctx, { cols: 1e9, rows: 999999999999 })
    expect(ctx.pty.resize).toHaveBeenCalledWith(1000, 1000)
  })

  it("clamps negative dimensions to one", () => {
    const ctx = makeCtx()
    resizeTerminal(ctx, { cols: -5, rows: -100 })
    expect(ctx.pty.resize).toHaveBeenCalledWith(1, 1)
  })

  it("treats booleans as numbers", () => {
    const ctx = makeCtx()
    resizeTerminal(ctx, { cols: true, rows: false })
    expect(ctx.pty.resize).toHaveBeenCalledWith(1, 24)
  })

  it("ignores junk strings", () => {
    const ctx = makeCtx()
    resizeTerminal(ctx, { cols: "80abc", rows: ["24"] as unknown as number })
    expect(ctx.pty.resize).toHaveBeenCalledWith(80, 24)
  })
})

describe("notify unicode edge cases", () => {
  it("passes through unicode titles and bodies under the caps", () => {
    const ctx = makeCtx()
    notify(ctx, { title: "导出完成 🎉", body: "PDF 已下载" })
    expect(ctx.notifier.show).toHaveBeenCalledWith("导出完成 🎉", "PDF 已下载")
  })

  it("trims before capping", () => {
    const ctx = makeCtx()
    notify(ctx, { title: `  ${"t".repeat(100)}  `, body: "b" })
    expect(ctx.notifier.show).toHaveBeenCalledWith("t".repeat(64), "b")
  })
})

describe("openExternal adversarial URLs", () => {
  it("normalizes uppercase protocols", async () => {
    const ctx = makeCtx()
    await openExternal(ctx, { url: "HTTPS://example.com/x" })
    expect(ctx.system.openExternal).toHaveBeenCalledWith("https://example.com/x")
  })

  it("allows user-info URLs but keeps them intact", async () => {
    const ctx = makeCtx()
    await openExternal(ctx, { url: "https://user:pass@example.com/x" })
    expect(ctx.system.openExternal).toHaveBeenCalledWith("https://user:pass@example.com/x")
  })

  it("rejects protocol-relative and empty-host URLs", async () => {
    const ctx = makeCtx()
    await expect(openExternal(ctx, { url: "//example.com/x" })).rejects.toThrow()
    await expect(openExternal(ctx, { url: "http://" })).rejects.toThrow()
    await expect(openExternal(ctx, { url: "http://?" })).rejects.toThrow()
    expect(ctx.system.openExternal).not.toHaveBeenCalled()
  })

  it("propagates openExternal failures", async () => {
    const ctx = makeCtx()
    ctx.system.openExternal.mockRejectedValue(new Error("no handler"))
    await expect(openExternal(ctx, { url: "https://example.com" })).rejects.toThrow("no handler")
  })

  it("keeps fragments intact in the opened URL", async () => {
    const ctx = makeCtx()
    await openExternal(ctx, { url: "https://example.com/a?b=1#frag" })
    expect(ctx.system.openExternal).toHaveBeenCalledWith("https://example.com/a?b=1#frag")
  })
})

describe("menu state object pollution", () => {
  it("treats __proto__ and constructor ids as inert keys", () => {
    const ctx = makeCtx()
    expect(() => setMenuState(ctx, { state: { ["__proto__"]: true, ["constructor"]: false } })).not.toThrow()
    expect(ctx.menu.setChecked).toHaveBeenCalledWith("__proto__", true)
    expect(ctx.menu.setChecked).toHaveBeenCalledWith("constructor", false)
  })

  it("accepts exactly the maximum number of entries", () => {
    const ctx = makeCtx()
    const state: Record<string, boolean> = {}
    for (let i = 0; i < 64; i++) state[`item-${i}`] = true
    expect(() => setMenuState(ctx, { state })).not.toThrow()
    expect(ctx.menu.setChecked).toHaveBeenCalledTimes(64)
  })

  it("rejects state with an inherited-only prototype key present", () => {
    const ctx = makeCtx()
    const state = Object.create({ "inherited-key": true })
    state["own"] = true
    setMenuState(ctx, { state })
    expect(ctx.menu.setChecked).toHaveBeenCalledTimes(1)
    expect(ctx.menu.setChecked).toHaveBeenCalledWith("own", true)
  })
})

describe("listDirectory adversarial listings", () => {
  it("ignores non-string directory entries", async () => {
    const ctx = makeCtx()
    ctx.fs.listFileNames.mockResolvedValue([
      "a.underleaf",
      null,
      42,
      { name: "evil.underleaf" },
      "B.UNDERLEAF",
    ] as unknown as string[])
    expect(await listDirectory(ctx, { path: "/Documents/Underleaf" })).toEqual([
      path.join("/Documents/Underleaf", "a.underleaf"),
      path.join("/Documents/Underleaf", "B.UNDERLEAF"),
    ])
  })
})

describe("non-Error fs rejections", () => {
  const docs = path.join("/Documents", "Underleaf")

  it("wraps string rejections into readable messages", async () => {
    const ctx = makeCtx()
    ctx.fs.readFileText.mockRejectedValue("ENOENT")
    await expect(readUnderleafFile(ctx, { path: path.join(docs, "a.underleaf") })).rejects.toThrow(
      "Failed to read file: ENOENT",
    )
  })

  it("wraps number and undefined rejections without crashing", async () => {
    const ctx = makeCtx()
    ctx.fs.writeFileText.mockRejectedValue(42)
    await expect(writeUnderleafFile(ctx, { path: path.join(docs, "a.underleaf"), data: "x" })).rejects.toThrow(
      "Failed to write file: 42",
    )
    ctx.fs.writeFileText.mockRejectedValue(undefined)
    await expect(writeUnderleafFile(ctx, { path: path.join(docs, "a.underleaf"), data: "x" })).rejects.toThrow(
      "Failed to write file: undefined",
    )
  })
})
