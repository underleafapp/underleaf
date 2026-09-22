import { describe, it, expect, vi, type Mock } from "vitest"
import path from "node:path"
import { openFilePath, isUnderleafPath } from "./open-file.ts"
import { PathAuthorizer, type CommandContext } from "./commands.ts"

function makeCtx(): CommandContext & {
  fs: {
    readFileText: Mock
    writeFileText: Mock
    replaceFile: Mock
    listFileNames: Mock
    unlink: Mock
    rm: Mock
    mkdirSync: Mock
    stat: Mock
  }
  recents: { list: Mock; push: Mock; clear: Mock }
  window: { setExportProgress: Mock; setAgentBadge: Mock; showAndFocus: Mock }
  openFile: { send: Mock }
} {
  const fs = {
    readFileText: vi.fn(),
    writeFileText: vi.fn(),
    replaceFile: vi.fn(),
    listFileNames: vi.fn(),
    unlink: vi.fn(),
    rm: vi.fn(),
    mkdirSync: vi.fn(),
    stat: vi.fn().mockResolvedValue(null),
  }
  return {
    fs,
    dialogs: { hasWindow: vi.fn(), showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
    system: { getPath: vi.fn(), shell: "/bin/zsh", openExternal: vi.fn(), getAccentColor: vi.fn() },
    pty: { isRunning: vi.fn(), start: vi.fn(), stop: vi.fn(), write: vi.fn(), resize: vi.fn() },
    runs: { start: vi.fn(), kill: vi.fn(), isRunning: vi.fn() },
    send: vi.fn(),
    updater: { checkForUpdates: vi.fn(), downloadAndInstall: vi.fn() },
    theme: { setThemeSource: vi.fn() },
    menu: { setChecked: vi.fn() },
    notifier: { show: vi.fn() },
    window: { setExportProgress: vi.fn(), setAgentBadge: vi.fn(), showAndFocus: vi.fn() },
    recents: { list: vi.fn(() => []), push: vi.fn(), clear: vi.fn() },
    openFile: { send: vi.fn() },
    authorizer: new PathAuthorizer(path.join("/Documents", "Underleaf"), "/UserData"),
    runsDir: path.join("/Documents", "Underleaf", "Runs"),
  }
}

const DOCS = path.join("/Documents", "Underleaf")

describe("isUnderleafPath", () => {
  it("matches .underleaf case-insensitively", () => {
    expect(isUnderleafPath("a.underleaf")).toBe(true)
    expect(isUnderleafPath("A.UNDERLEAF")).toBe(true)
  })

  it("rejects other extensions and non-strings", () => {
    expect(isUnderleafPath("a.pdf")).toBe(false)
    expect(isUnderleafPath("a.underleaf.bak")).toBe(false)
    expect(isUnderleafPath(42)).toBe(false)
    expect(isUnderleafPath(null)).toBe(false)
    expect(isUnderleafPath(undefined)).toBe(false)
  })
})

describe("openFilePath", () => {
  it("opens a trusted file anywhere, authorizing it", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockResolvedValue({ isFile: true })
    expect(await openFilePath(ctx, "/tmp/export.underleaf", { trust: true })).toBe(true)
    expect(ctx.authorizer.isAuthorized("/tmp/export.underleaf")).toBe(true)
    expect(ctx.recents.push).toHaveBeenCalledWith("/tmp/export.underleaf")
    expect(ctx.window.showAndFocus).toHaveBeenCalled()
    expect(ctx.openFile.send).toHaveBeenCalledWith("/tmp/export.underleaf")
  })

  it("opens an untrusted deep link only inside authorized dirs", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockResolvedValue({ isFile: true })
    expect(await openFilePath(ctx, path.join(DOCS, "doc.underleaf"), { trust: false })).toBe(true)
    expect(ctx.openFile.send).toHaveBeenCalledWith(path.join(DOCS, "doc.underleaf"))
  })

  it("rejects an untrusted deep link outside authorized dirs", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockResolvedValue({ isFile: true })
    expect(await openFilePath(ctx, "/etc/passwd.underleaf", { trust: false })).toBe(false)
    expect(ctx.recents.push).not.toHaveBeenCalled()
    expect(ctx.window.showAndFocus).not.toHaveBeenCalled()
    expect(ctx.openFile.send).not.toHaveBeenCalled()
  })

  it("does not authorize on behalf of a deep link", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockResolvedValue({ isFile: true })
    await openFilePath(ctx, "/tmp/evil.underleaf", { trust: false })
    expect(ctx.authorizer.isAuthorized("/tmp/evil.underleaf")).toBe(false)
  })

  it("rejects non-file paths and non-underleaf files", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockResolvedValue({ isFile: false })
    expect(await openFilePath(ctx, "/tmp/x.underleaf", { trust: true })).toBe(false)

    ctx.fs.stat.mockResolvedValue({ isFile: true })
    expect(await openFilePath(ctx, "/tmp/x.pdf", { trust: true })).toBe(false)
    expect(ctx.openFile.send).not.toHaveBeenCalled()
  })

  it("rejects missing files", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockResolvedValue(null)
    expect(await openFilePath(ctx, "/tmp/gone.underleaf", { trust: true })).toBe(false)
    expect(ctx.openFile.send).not.toHaveBeenCalled()
  })

  it("tolerates stat failures", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockRejectedValue(new Error("EACCES"))
    expect(await openFilePath(ctx, "/tmp/x.underleaf", { trust: true })).toBe(false)
  })

  it("resolves relative paths against the cwd", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockResolvedValue({ isFile: true })
    const resolved = path.resolve("doc.underleaf")
    await openFilePath(ctx, "doc.underleaf", { trust: true })
    expect(ctx.recents.push).toHaveBeenCalledWith(resolved)
    expect(ctx.openFile.send).toHaveBeenCalledWith(resolved)
  })

  it("opens then focuses then sends, in that order", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockResolvedValue({ isFile: true })
    const calls: string[] = []
    ctx.recents.push.mockImplementation(() => calls.push("push"))
    ctx.window.showAndFocus.mockImplementation(() => calls.push("focus"))
    ctx.openFile.send.mockImplementation(() => calls.push("send"))
    await openFilePath(ctx, "/tmp/x.underleaf", { trust: true })
    expect(calls).toEqual(["push", "focus", "send"])
  })

  it("does not send when recents.push throws", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockResolvedValue({ isFile: true })
    ctx.recents.push.mockImplementation(() => {
      throw new Error("recents broken")
    })
    await expect(openFilePath(ctx, "/tmp/x.underleaf", { trust: true })).rejects.toThrow(
      "recents broken",
    )
    expect(ctx.window.showAndFocus).not.toHaveBeenCalled()
    expect(ctx.openFile.send).not.toHaveBeenCalled()
  })

  it("rejects directories that end in .underleaf", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockResolvedValue({ isFile: false })
    expect(await openFilePath(ctx, "/tmp/folder.underleaf", { trust: true })).toBe(false)
    expect(ctx.openFile.send).not.toHaveBeenCalled()
  })

  it("accepts untrusted paths inside the user-data directory", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockResolvedValue({ isFile: true })
    const target = path.join("/UserData", "code-blocks", "x.underleaf")
    expect(await openFilePath(ctx, target, { trust: false })).toBe(true)
    expect(ctx.openFile.send).toHaveBeenCalledWith(target)
  })

  it("rejects stat results that are not files even when trusted", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockResolvedValue({ isFile: false } as any)
    expect(await openFilePath(ctx, "/tmp/x.underleaf", { trust: true })).toBe(false)
  })
})
