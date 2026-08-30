import { describe, it, expect, vi, beforeEach, type Mock } from "vitest"
import path from "node:path"
import { mkdtempSync, rmSync, mkdirSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import {
  COMMANDS,
  dispatch,
  PathAuthorizer,
  isInside,
  openFileDialog,
  saveFileDialog,
  readUnderleafFile,
  writeUnderleafFile,
  getDocumentsDir,
  listDirectory,
  moveFile,
  deleteFile,
  openExternal,
  writeTerminal,
  resizeTerminal,
  runCodeBlock,
  killCodeBlockRun,
  cleanupCodeBlock,
  checkForUpdates,
  installUpdate,
  setMenuState,
  notify,
  setExportProgress,
  setAgentBadge,
  getAccentColor,
  normalizeAccentColor,
  DEFAULT_ACCENT,
  type CommandContext,
} from "./commands.ts"

function makeCtx(
  overrides: Partial<Pick<CommandContext, "authorizer" | "runsDir">> = {},
): CommandContext & {
  fs: {
    readFileText: Mock
    writeFileText: Mock
    writeFileTextExclusive: Mock
    listFileNames: Mock
    unlink: Mock
    rm: Mock
    mkdirSync: Mock
    stat: Mock
  }
  dialogs: { hasWindow: Mock; showOpenDialog: Mock; showSaveDialog: Mock }
  system: { getPath: Mock; shell: string; openExternal: Mock; getAccentColor: Mock }
  pty: { isRunning: Mock; start: Mock; stop: Mock; write: Mock; resize: Mock }
  runs: { start: Mock; kill: Mock; isRunning: Mock }
  send: Mock
  updater: { checkForUpdates: Mock; downloadAndInstall: Mock }
  theme: { setThemeSource: Mock }
  menu: { setChecked: Mock }
  notifier: { show: Mock }
  window: { setExportProgress: Mock; setAgentBadge: Mock; showAndFocus: Mock }
  recents: { list: Mock; push: Mock; clear: Mock }
  openFile: { send: Mock }
} {
  const fs = {
    readFileText: vi.fn(),
    writeFileText: vi.fn(),
    writeFileTextExclusive: vi.fn(),
    listFileNames: vi.fn(),
    unlink: vi.fn(),
    rm: vi.fn(),
    mkdirSync: vi.fn(),
    stat: vi.fn().mockResolvedValue(null),
  }
  const dialogs = {
    hasWindow: vi.fn(() => true),
    showOpenDialog: vi.fn().mockResolvedValue(null),
    showSaveDialog: vi.fn().mockResolvedValue(null),
  }
  const system = {
    getPath: vi.fn((name: string) => (name === "documents" ? "/Documents" : "/UserData")),
    shell: "/bin/zsh",
    openExternal: vi.fn(),
    getAccentColor: vi.fn(() => DEFAULT_ACCENT),
  }
  const pty = {
    isRunning: vi.fn(() => true),
    start: vi.fn(),
    stop: vi.fn(),
    write: vi.fn(),
    resize: vi.fn(),
  }
  const runs = {
    start: vi.fn(),
    kill: vi.fn(),
    isRunning: vi.fn(() => false),
  }
  const send = vi.fn()
  const updater = {
    checkForUpdates: vi.fn(),
    downloadAndInstall: vi.fn(),
  }
  const theme = {
    setThemeSource: vi.fn(),
  }
  const menu = {
    setChecked: vi.fn(),
  }
  const notifier = {
    show: vi.fn(),
  }
  const window = {
    setExportProgress: vi.fn(),
    setAgentBadge: vi.fn(),
    showAndFocus: vi.fn(),
  }
  const recents = {
    list: vi.fn(() => []),
    push: vi.fn(),
    clear: vi.fn(),
  }
  const openFile = {
    send: vi.fn(),
  }
  return {
    fs,
    dialogs,
    system,
    pty,
    runs,
    send,
    updater,
    theme,
    menu,
    notifier,
    window,
    recents,
    openFile,
    authorizer: new PathAuthorizer(path.join("/Documents", "Underleaf"), "/UserData"),
    runsDir: path.join("/Documents", "Underleaf", "Runs"),
    ...overrides,
  }
}

function denyAllAuthorizer(): PathAuthorizer {
  const authorizer = new PathAuthorizer(path.join("/auth-docs", "Underleaf"), "/auth-userdata")
  return authorizer
}

describe("isInside", () => {
  it("returns true for the base itself", () => {
    expect(isInside("/a/b", "/a/b")).toBe(true)
  })

  it("returns true for nested paths", () => {
    expect(isInside("/a/b", "/a/b/c/d")).toBe(true)
  })

  it("returns false for siblings", () => {
    expect(isInside("/a/b", "/a/c")).toBe(false)
  })

  it("returns false for prefixes that are not path segments", () => {
    expect(isInside("/a/b", "/a/bad")).toBe(false)
  })

  it("is not fooled by traversal", () => {
    expect(isInside("/a/b", "/a/b/../../etc/passwd")).toBe(false)
  })
})

describe("PathAuthorizer", () => {
  const docs = path.join("/home/user/Documents", "Underleaf")
  const userData = "/home/user/Library/Application Support/Underleaf"

  it("authorizes paths inside Documents/Underleaf", () => {
    const auth = new PathAuthorizer(docs, userData)
    expect(auth.isAuthorized(path.join(docs, "a.underleaf"))).toBe(true)
  })

  it("authorizes paths inside userData", () => {
    const auth = new PathAuthorizer(docs, userData)
    expect(auth.isAuthorized(path.join(userData, "code-blocks", "x"))).toBe(true)
  })

  it("denies paths outside both roots", () => {
    const auth = new PathAuthorizer(docs, userData)
    expect(auth.isAuthorized("/etc/passwd")).toBe(false)
    expect(auth.isAuthorized("/home/user/Documents/Other/a.underleaf")).toBe(false)
    expect(auth.isAuthorized("/home/user/Documents/Underleaf_evil/x")).toBe(false)
  })

  it("authorize() grants an explicit path even outside the roots", () => {
    const auth = new PathAuthorizer(docs, userData)
    expect(auth.isAuthorized("/tmp/export.underleaf")).toBe(false)
    auth.authorize("/tmp/export.underleaf")
    expect(auth.isAuthorized("/tmp/export.underleaf")).toBe(true)
  })

  it("require() returns the path when authorized", () => {
    const auth = new PathAuthorizer(docs, userData)
    expect(auth.require({ path: path.join(docs, "a.underleaf") }, "path")).toBe(path.join(docs, "a.underleaf"))
  })

  it("require() rejects missing, empty and non-string values", () => {
    const auth = new PathAuthorizer(docs, userData)
    expect(() => auth.require(undefined, "path")).toThrow('Missing or invalid "path" argument')
    expect(() => auth.require({}, "path")).toThrow('Missing or invalid "path" argument')
    expect(() => auth.require({ path: "" }, "path")).toThrow('Missing or invalid "path" argument')
    expect(() => auth.require({ path: 42 }, "path")).toThrow('Missing or invalid "path" argument')
  })

  it("require() rejects unauthorized paths", () => {
    const auth = new PathAuthorizer(docs, userData)
    expect(() => auth.require({ path: "/etc/passwd" }, "path")).toThrow("Access denied")
  })
})

describe("PathAuthorizer edge cases", () => {
  const docs = path.join("/home/user/Documents", "Underleaf")
  const userData = "/home/user/Library/Application Support/Underleaf"

  it("resolves relative paths against the cwd", () => {
    const auth = new PathAuthorizer(docs, userData)
    expect(auth.isAuthorized(path.join(docs, "..", "Underleaf"))).toBe(true)
    expect(auth.isAuthorized(path.join(docs, "sub", "..", "a.underleaf"))).toBe(true)
  })

  it("handles trailing separators and dot segments", () => {
    const auth = new PathAuthorizer(docs, userData)
    expect(auth.isAuthorized(path.join(docs, "a.underleaf", "."))).toBe(true)
    expect(auth.isAuthorized(path.join(docs, "."))).toBe(true)
    expect(auth.isAuthorized(path.join(docs, "a", "..", "b.underleaf"))).toBe(true)
  })

  it("authorizing the same path twice is idempotent", () => {
    const auth = new PathAuthorizer(docs, userData)
    auth.authorize("/tmp/same.underleaf")
    auth.authorize("/tmp/same.underleaf")
    expect(auth.isAuthorized("/tmp/same.underleaf")).toBe(true)
  })

  it("require() rejects array and non-object args", () => {
    const auth = new PathAuthorizer(docs, userData)
    expect(() => auth.require([] as unknown as Record<string, unknown>, "path")).toThrow(
      'Missing or invalid "path" argument',
    )
    expect(() => auth.require("nope" as unknown as Record<string, unknown>, "path")).toThrow(
      'Missing or invalid "path" argument',
    )
  })

  it("rejects null-byte paths", () => {
    const auth = new PathAuthorizer(docs, userData)
    expect(auth.isAuthorized(`${docs}\0evil`)).toBe(false)
  })

  it("does not authorize a path through a symlink escaping the document root", () => {
    const root = mkdtempSync(path.join(tmpdir(), "authorizer-"))
    const docs = path.join(root, "Documents", "Underleaf")
    const outside = path.join(root, "outside")
    mkdirSync(docs, { recursive: true })
    mkdirSync(outside, { recursive: true })
    const link = path.join(docs, "linked")
    symlinkSync(outside, link, "dir")
    try {
      const auth = new PathAuthorizer(docs, path.join(root, "userdata"))
      expect(auth.isAuthorized(path.join(link, "secret.underleaf"))).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe("openFileDialog", () => {
  it("returns null when there is no window", async () => {
    const ctx = makeCtx()
    ctx.dialogs.hasWindow.mockReturnValue(false)
    expect(await openFileDialog(ctx)).toBeNull()
    expect(ctx.dialogs.showOpenDialog).not.toHaveBeenCalled()
  })

  it("authorizes and returns the picked path", async () => {
    const ctx = makeCtx()
    ctx.dialogs.showOpenDialog.mockResolvedValue("/tmp/picked.underleaf")
    expect(await openFileDialog(ctx)).toBe("/tmp/picked.underleaf")
    expect(ctx.authorizer.isAuthorized("/tmp/picked.underleaf")).toBe(true)
  })

  it("returns null on cancel", async () => {
    const ctx = makeCtx()
    ctx.dialogs.showOpenDialog.mockResolvedValue(null)
    expect(await openFileDialog(ctx)).toBeNull()
  })
})

describe("saveFileDialog", () => {
  it("defaults the file name to Untitled.underleaf", async () => {
    const ctx = makeCtx()
    ctx.dialogs.showSaveDialog.mockResolvedValue("/x/y.underleaf")
    await saveFileDialog(ctx, undefined)
    expect(ctx.dialogs.showSaveDialog).toHaveBeenCalledWith(path.join("/Documents", "Underleaf", "Untitled.underleaf"))
  })

  it("uses the provided default name", async () => {
    const ctx = makeCtx()
    ctx.dialogs.showSaveDialog.mockResolvedValue("/x/y.underleaf")
    await saveFileDialog(ctx, { defaultName: "My Doc" })
    expect(ctx.dialogs.showSaveDialog).toHaveBeenCalledWith(path.join("/Documents", "Underleaf", "My Doc"))
  })

  it("authorizes the saved path", async () => {
    const ctx = makeCtx()
    ctx.dialogs.showSaveDialog.mockResolvedValue("/tmp/saved.underleaf")
    await saveFileDialog(ctx, undefined)
    expect(ctx.authorizer.isAuthorized("/tmp/saved.underleaf")).toBe(true)
  })

  it("returns null on cancel", async () => {
    const ctx = makeCtx()
    ctx.dialogs.showSaveDialog.mockResolvedValue(null)
    expect(await saveFileDialog(ctx, undefined)).toBeNull()
  })
})

describe("read/write/delete/image commands", () => {
  const docs = path.join("/Documents", "Underleaf")

  it("readUnderleafFile reads an authorized file", async () => {
    const ctx = makeCtx()
    ctx.fs.readFileText.mockResolvedValue('{"blocks":[]}')
    await expect(readUnderleafFile(ctx, { path: path.join(docs, "a.underleaf") })).resolves.toBe('{"blocks":[]}')
    expect(ctx.fs.readFileText).toHaveBeenCalledWith(path.join(docs, "a.underleaf"))
  })

  it("readUnderleafFile wraps fs errors", async () => {
    const ctx = makeCtx()
    ctx.fs.readFileText.mockRejectedValue(new Error("ENOENT"))
    await expect(readUnderleafFile(ctx, { path: path.join(docs, "a.underleaf") })).rejects.toThrow("Failed to read file: ENOENT")
  })

  it("writeUnderleafFile writes data to an authorized path", async () => {
    const ctx = makeCtx()
    await writeUnderleafFile(ctx, { path: path.join(docs, "a.underleaf"), data: "data" })
    expect(ctx.fs.writeFileText).toHaveBeenCalledWith(path.join(docs, "a.underleaf"), "data")
  })

  it("writeUnderleafFile rejects missing data", async () => {
    const ctx = makeCtx()
    await expect(writeUnderleafFile(ctx, { path: path.join(docs, "a.underleaf") })).rejects.toThrow('Missing or invalid "data" argument')
    expect(ctx.fs.writeFileText).not.toHaveBeenCalled()
  })

  it("writeUnderleafFile wraps fs errors", async () => {
    const ctx = makeCtx()
    ctx.fs.writeFileText.mockRejectedValue(new Error("EACCES"))
    await expect(writeUnderleafFile(ctx, { path: path.join(docs, "a.underleaf"), data: "d" })).rejects.toThrow("Failed to write file: EACCES")
  })

  it("deleteFile removes an authorized file", async () => {
    const ctx = makeCtx()
    await deleteFile(ctx, { path: path.join(docs, "a.underleaf") })
    expect(ctx.fs.unlink).toHaveBeenCalledWith(path.join(docs, "a.underleaf"))
  })

  it("commands deny unauthorized paths", async () => {
    const ctx = makeCtx({ authorizer: denyAllAuthorizer() })
    await expect(readUnderleafFile(ctx, { path: "/etc/passwd" })).rejects.toThrow("Access denied")
    await expect(writeUnderleafFile(ctx, { path: "/etc/passwd", data: "x" })).rejects.toThrow("Access denied")
    await expect(deleteFile(ctx, { path: "/etc/passwd" })).rejects.toThrow("Access denied")
    expect(ctx.fs.readFileText).not.toHaveBeenCalled()
    expect(ctx.fs.writeFileText).not.toHaveBeenCalled()
    expect(ctx.fs.unlink).not.toHaveBeenCalled()
  })
})

describe("moveFile", () => {
  it("refuses to overwrite an existing destination", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockImplementation(async (filePath: string) =>
      filePath.endsWith("destination.underleaf") ? { isFile: true } : null)
    await expect(moveFile(ctx, {
      source: "/Documents/Underleaf/source.underleaf",
      destination: "/Documents/Underleaf/destination.underleaf",
    })).rejects.toThrow("destination already exists")
    expect(ctx.fs.readFileText).not.toHaveBeenCalled()
    expect(ctx.fs.writeFileText).not.toHaveBeenCalled()
  })

  it("uses an exclusive writer when the filesystem port provides one", async () => {
    const ctx = makeCtx()
    ctx.fs.readFileText.mockResolvedValue("source")
    ctx.fs.stat.mockResolvedValue(null)
    await moveFile(ctx, {
      source: "/Documents/Underleaf/source.underleaf",
      destination: "/Documents/Underleaf/destination.underleaf",
    })
    expect(ctx.fs.writeFileTextExclusive).toHaveBeenCalledWith(
      "/Documents/Underleaf/destination.underleaf", "source",
    )
    expect(ctx.fs.unlink).toHaveBeenCalledWith("/Documents/Underleaf/source.underleaf")
  })

  it("checks sidecar collisions before moving the primary file", async () => {
    const ctx = makeCtx()
    ctx.fs.stat.mockImplementation(async (filePath: string) => {
      if (filePath.endsWith("source.underleaf.versions")) return { isFile: true }
      if (filePath.endsWith("destination.underleaf.versions")) return { isFile: true }
      return null
    })
    await expect(moveFile(ctx, {
      source: "/Documents/Underleaf/source.underleaf",
      destination: "/Documents/Underleaf/destination.underleaf",
    })).rejects.toThrow("destination version sidecar already exists")
    expect(ctx.fs.readFileText).not.toHaveBeenCalled()
    expect(ctx.fs.writeFileTextExclusive).not.toHaveBeenCalled()
    expect(ctx.fs.unlink).not.toHaveBeenCalled()
  })
})

describe("getDocumentsDir", () => {
  it("creates and returns the Documents/Underleaf dir", () => {
    const ctx = makeCtx()
    expect(getDocumentsDir(ctx)).toBe(path.join("/Documents", "Underleaf"))
    expect(ctx.fs.mkdirSync).toHaveBeenCalledWith(path.join("/Documents", "Underleaf"))
  })
})

describe("listDirectory", () => {
  it("returns only .underleaf files with full paths", async () => {
    const ctx = makeCtx()
    ctx.fs.listFileNames.mockResolvedValue(["a.underleaf", "B.UNDERLEAF", "c.txt", "d.underleaf.bak"])
    const result = await listDirectory(ctx, { path: "/Documents/Underleaf" })
    expect(result).toEqual([
      path.join("/Documents/Underleaf", "a.underleaf"),
      path.join("/Documents/Underleaf", "B.UNDERLEAF"),
    ])
  })

  it("returns an empty list when the directory cannot be read", async () => {
    const ctx = makeCtx()
    ctx.fs.listFileNames.mockRejectedValue(new Error("ENOENT"))
    expect(await listDirectory(ctx, { path: "/Documents/Underleaf" })).toEqual([])
  })
})

describe("openExternal", () => {
  it("opens https and http URLs", async () => {
    const ctx = makeCtx()
    await openExternal(ctx, { url: "https://example.com/x?y=1" })
    expect(ctx.system.openExternal).toHaveBeenCalledWith("https://example.com/x?y=1")
    await openExternal(ctx, { url: "http://localhost:8788/api" })
    expect(ctx.system.openExternal).toHaveBeenCalledWith("http://localhost:8788/api")
  })

  it("rejects missing or non-string urls", async () => {
    const ctx = makeCtx()
    await expect(openExternal(ctx, undefined)).rejects.toThrow('Missing or invalid "url" argument')
    await expect(openExternal(ctx, {})).rejects.toThrow('Missing or invalid "url" argument')
    await expect(openExternal(ctx, { url: 42 })).rejects.toThrow('Missing or invalid "url" argument')
    expect(ctx.system.openExternal).not.toHaveBeenCalled()
  })

  it("rejects malformed urls", async () => {
    const ctx = makeCtx()
    await expect(openExternal(ctx, { url: "not a url" })).rejects.toThrow("Invalid URL")
    expect(ctx.system.openExternal).not.toHaveBeenCalled()
  })

  it("blocks non-http(s) protocols", async () => {
    const ctx = makeCtx()
    await expect(openExternal(ctx, { url: "file:///etc/passwd" })).rejects.toThrow("Blocked non-http(s) URL")
    await expect(openExternal(ctx, { url: "javascript:alert(1)" })).rejects.toThrow("Blocked non-http(s) URL")
    await expect(openExternal(ctx, { url: "intent://x" })).rejects.toThrow("Blocked non-http(s) URL")
    expect(ctx.system.openExternal).not.toHaveBeenCalled()
  })
})

describe("terminal commands", () => {
  it("writeTerminal writes data to a running terminal", () => {
    const ctx = makeCtx()
    writeTerminal(ctx, { data: "ls\n" })
    expect(ctx.pty.write).toHaveBeenCalledWith("ls\n")
  })

  it("writeTerminal throws when the terminal is not running", () => {
    const ctx = makeCtx()
    ctx.pty.isRunning.mockReturnValue(false)
    expect(() => writeTerminal(ctx, { data: "ls\n" })).toThrow("Terminal is not running")
    expect(ctx.pty.write).not.toHaveBeenCalled()
  })

  it("writeTerminal rejects missing data", () => {
    const ctx = makeCtx()
    expect(() => writeTerminal(ctx, undefined)).toThrow('Missing or invalid "data" argument')
  })

  it("resizeTerminal clamps and floors cols/rows", () => {
    const ctx = makeCtx()
    resizeTerminal(ctx, { cols: 0, rows: 0 })
    expect(ctx.pty.resize).toHaveBeenCalledWith(80, 24)
    resizeTerminal(ctx, { cols: 3.7, rows: "5.1" })
    expect(ctx.pty.resize).toHaveBeenCalledWith(3, 5)
    resizeTerminal(ctx, {})
    expect(ctx.pty.resize).toHaveBeenCalledWith(80, 24)
    resizeTerminal(ctx, { cols: Number.NaN, rows: Number.NaN })
    expect(ctx.pty.resize).toHaveBeenCalledWith(80, 24)
  })

  it("resizeTerminal throws when the terminal is not running", () => {
    const ctx = makeCtx()
    ctx.pty.isRunning.mockReturnValue(false)
    expect(() => resizeTerminal(ctx, { cols: 80, rows: 24 })).toThrow("Terminal is not running")
    expect(ctx.pty.resize).not.toHaveBeenCalled()
  })
})

describe("runCodeBlock", () => {
  const tempDirs: string[] = []
  beforeEach(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
    tempDirs.length = 0
  })

  function makeBlockCtx(): ReturnType<typeof makeCtx> {
    const ctx = makeCtx()
    const dir = mkdtempSync(path.join(tmpdir(), "code-blocks-"))
    tempDirs.push(dir)
    ctx.runsDir = dir
    return ctx
  }

  it("starts a captured run and returns run_id + file_path + short command", () => {
    const ctx = makeBlockCtx()
    const result = runCodeBlock(ctx, { blockId: "my block!", code: "print(1)", language: "python", args: "", draftTitle: "Lab Report", blockName: "Plot" })
    expect(ctx.runs.start).toHaveBeenCalledTimes(1)
    const request = ctx.runs.start.mock.calls[0][0]
    expect(request.command).toBe("python3 'Plot.py'")
    expect(request.cwd).toBe(path.join(ctx.runsDir, "Lab_Report", "Plot"))
    expect(request.shell).toBe("/bin/zsh")
    expect(request.timeoutMs).toBe(60_000)
    expect(request.onOutput).toBeTypeOf("function")
    expect(request.onResult).toBeTypeOf("function")
    expect(typeof result.run_id).toBe("string")
    expect(result.file_path).toContain("Plot.py")
    expect(result.command).toBe("python3 'Plot.py'")
    expect(ctx.pty.write).not.toHaveBeenCalled()
  })

  it("falls back to untitled/blockId slugs when draftTitle/blockName are missing", () => {
    const ctx = makeBlockCtx()
    runCodeBlock(ctx, { blockId: "b2", code: "x", language: "python", args: "" })
    const request = ctx.runs.start.mock.calls[0][0]
    expect(request.cwd).toBe(path.join(ctx.runsDir, "untitled", "b2"))
    expect(request.command).toBe("python3 'b2.py'")
  })

  it("uses immutable draft and block ids when supplied", () => {
    const ctx = makeBlockCtx()
    runCodeBlock(ctx, {
      draftId: "draft-a",
      draftTitle: "Same title",
      blockName: "Same name",
      blockId: "block-a",
      code: "x",
      language: "python",
      args: "",
    })
    expect(ctx.runs.start.mock.calls[0][0].cwd).toBe(path.join(ctx.runsDir, "draft-a", "block-a"))
  })

  it("streams output and results to the renderer via the send port", () => {
    const ctx = makeBlockCtx()
    const { run_id } = runCodeBlock(ctx, { blockId: "b", code: "print(1)", language: "python", args: "" })
    const request = ctx.runs.start.mock.calls[0][0]
    request.onOutput("hello\n")
    expect(ctx.send).toHaveBeenCalledWith("run-output", { run_id, data: Buffer.from("hello\n").toString("base64") })
    const result = { exitCode: 0, timedOut: false, stdout: "hello\n", stderr: "", durationMs: 12, artifacts: [] }
    request.onResult(result)
    expect(ctx.send).toHaveBeenCalledWith("run-result", { run_id, language: "python", ...result })
  })

  it("rejects a run while another run is in progress", () => {
    const ctx = makeBlockCtx()
    ctx.runs.start.mockImplementation(() => {
      throw new Error("A code run is already in progress")
    })
    expect(() => runCodeBlock(ctx, { blockId: "b", code: "x", language: "python", args: "" })).toThrow(
      "A code run is already in progress",
    )
  })

  it("validates code/language/args arguments", () => {
    const ctx = makeBlockCtx()
    expect(() => runCodeBlock(ctx, { blockId: "b", code: "x" })).toThrow('Missing or invalid "code"/"language"/"args" arguments')
    expect(() => runCodeBlock(ctx, { blockId: "b", language: "python", args: "" })).toThrow('Missing or invalid "code"/"language"/"args" arguments')
    expect(ctx.runs.start).not.toHaveBeenCalled()
  })

  it("keeps the sanitized block dir inside runsDir", () => {
    const ctx = makeBlockCtx()
    const { file_path } = runCodeBlock(ctx, { blockId: "../evil", code: "x", language: "python", args: "" })
    const resolved = path.resolve(file_path)
    expect(resolved.startsWith(path.resolve(ctx.runsDir) + path.sep)).toBe(true)
    expect(path.basename(path.dirname(file_path))).toBe(".._evil")
  })
})

describe("killCodeBlockRun", () => {
  it("kills the active run", () => {
    const ctx = makeCtx()
    killCodeBlockRun(ctx)
    expect(ctx.runs.kill).toHaveBeenCalled()
  })

  it("propagates the no-active-run error", () => {
    const ctx = makeCtx()
    ctx.runs.kill.mockImplementation(() => {
      throw new Error("No code run in progress")
    })
    expect(() => killCodeBlockRun(ctx)).toThrow("No code run in progress")
  })
})

describe("cleanupCodeBlock", () => {
  it("removes the run workspace recursively", async () => {
    const ctx = makeCtx()
    await cleanupCodeBlock(ctx, { blockId: "b1", draftTitle: "Lab", blockName: "Plot" })
    expect(ctx.fs.rm).toHaveBeenCalledWith(path.join("/Documents/Underleaf/Runs", "Lab", "Plot"), { recursive: true, force: true })
  })

  it("falls back to untitled/blockId slugs when names are missing", async () => {
    const ctx = makeCtx()
    await cleanupCodeBlock(ctx, { blockId: "b1" })
    expect(ctx.fs.rm).toHaveBeenCalledWith(path.join("/Documents/Underleaf/Runs", "untitled", "b1"), { recursive: true, force: true })
  })

  it("wraps fs errors", async () => {
    const ctx = makeCtx()
    ctx.fs.rm.mockRejectedValue(new Error("EPERM"))
    await expect(cleanupCodeBlock(ctx, { blockId: "b1" })).rejects.toThrow("Failed to clean up code block: EPERM")
  })
})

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

describe("dispatch adversarial inputs", () => {
  it("coerces array args to undefined behavior", async () => {
    const ctx = makeCtx()
    await expect(dispatch(ctx, "read_underleaf_file", ["x"] as unknown as Record<string, unknown>)).rejects.toThrow(
      'Missing or invalid "path" argument',
    )
  })

  it("rejects empty-string commands", async () => {
    const ctx = makeCtx()
    await expect(dispatch(ctx, "", undefined)).rejects.toThrow("Unknown command: ")
  })
})

describe("dispatch", () => {
  it("exposes every documented command in the whitelist", () => {
    for (const cmd of [
      "open_file_dialog",
      "save_file_dialog",
      "read_underleaf_file",
      "write_underleaf_file",
      "get_documents_dir",
      "list_directory",
      "delete_file",
      "start_terminal",
      "write_terminal",
      "resize_terminal",
      "stop_terminal",
      "run_code_block",
      "kill_code_run",
      "cleanup_code_block",
      "open_external",
      "check_for_updates",
      "install_update",
      "set_native_theme",
      "get_accent_color",
      "set_menu_state",
      "notify",
      "set_export_progress",
      "set_agent_badge",
    ]) {
      expect(COMMANDS.has(cmd)).toBe(true)
    }
  })

  it("rejects unknown commands", async () => {
    const ctx = makeCtx()
    await expect(dispatch(ctx, "rm_rf", undefined)).rejects.toThrow("Unknown command: rm_rf")
  })

  it("routes read_underleaf_file through the authorizer", async () => {
    const ctx = makeCtx({ authorizer: denyAllAuthorizer() })
    await expect(dispatch(ctx, "read_underleaf_file", { path: "/etc/passwd" })).rejects.toThrow("Access denied")
  })

  it("returns get_documents_dir", async () => {
    const ctx = makeCtx()
    await expect(dispatch(ctx, "get_documents_dir", undefined)).resolves.toBe(path.join("/Documents", "Underleaf"))
  })

  it("routes start_terminal and stop_terminal", async () => {
    const ctx = makeCtx()
    await dispatch(ctx, "start_terminal", undefined)
    expect(ctx.pty.start).toHaveBeenCalled()
    await dispatch(ctx, "stop_terminal", undefined)
    expect(ctx.pty.stop).toHaveBeenCalled()
  })

  it("routes set_native_theme for every valid theme source", async () => {
    for (const theme of ["light", "dark", "system"]) {
      const ctx = makeCtx()
      await dispatch(ctx, "set_native_theme", { theme })
      expect(ctx.theme.setThemeSource).toHaveBeenCalledWith(theme)
    }
  })

  it("rejects set_native_theme with a missing or invalid theme", async () => {
    for (const args of [undefined, {}, { theme: "" }, { theme: "midnight" }, { theme: 42 }]) {
      const ctx = makeCtx()
      await expect(dispatch(ctx, "set_native_theme", args)).rejects.toThrow(
        'Missing or invalid "theme" argument',
      )
      expect(ctx.theme.setThemeSource).not.toHaveBeenCalled()
    }
  })

  it("returns the system accent color", () => {
    const ctx = makeCtx()
    ctx.system.getAccentColor.mockReturnValue("#ff2d55")
    expect(getAccentColor(ctx)).toBe("#ff2d55")
  })

  it("routes get_accent_color through the system port", async () => {
    const ctx = makeCtx()
    ctx.system.getAccentColor.mockReturnValue("#007aff")
    await expect(dispatch(ctx, "get_accent_color", undefined)).resolves.toBe("#007aff")
    expect(ctx.system.getAccentColor).toHaveBeenCalledOnce()
  })

  it("routes set_menu_state", async () => {
    const ctx = makeCtx()
    await dispatch(ctx, "set_menu_state", { state: { "page-numbers": false } })
    expect(ctx.menu.setChecked).toHaveBeenCalledWith("page-numbers", false)
  })

  it("routes notify", async () => {
    const ctx = makeCtx()
    await dispatch(ctx, "notify", { title: "Done", body: "Finished" })
    expect(ctx.notifier.show).toHaveBeenCalledWith("Done", "Finished")
  })

  it("routes set_export_progress", async () => {
    const ctx = makeCtx()
    await dispatch(ctx, "set_export_progress", { active: true })
    expect(ctx.window.setExportProgress).toHaveBeenCalledWith(true)
  })

  it("routes set_agent_badge", async () => {
    const ctx = makeCtx()
    await dispatch(ctx, "set_agent_badge", { count: 3 })
    expect(ctx.window.setAgentBadge).toHaveBeenCalledWith(3)
  })

  it("routes run_code_block", async () => {
    const ctx = makeCtx()
    const dir = mkdtempSync(path.join(tmpdir(), "code-blocks-dispatch-"))
    try {
      ctx.runsDir = dir
      const result = await dispatch(ctx, "run_code_block", { blockId: "b", code: "x", language: "python", args: "" })
      expect(result).toMatchObject({ run_id: expect.any(String), file_path: expect.any(String), command: expect.stringContaining("python3") })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("routes kill_code_run", async () => {
    const ctx = makeCtx()
    await dispatch(ctx, "kill_code_run", undefined)
    expect(ctx.runs.kill).toHaveBeenCalled()
  })

  it("coerces non-object args to undefined", async () => {
    const ctx = makeCtx()
    await expect(dispatch(ctx, "save_file_dialog", undefined)).resolves.toBeNull()
    ctx.dialogs.showSaveDialog.mockResolvedValue(null)
  })

  it("every whitelisted command has a dispatch case", async () => {
    for (const cmd of COMMANDS) {
      const ctx = makeCtx()
      try {
        const result = dispatch(ctx, cmd, undefined)
        if (result instanceof Promise) {
          await result.catch(() => {})
        }
      } catch (err) {
        expect((err as Error).message, `dispatch("${cmd}") fell through to "Unknown command"`).not.toBe(
          `Unknown command: ${cmd}`,
        )
      }
    }
  })
})
