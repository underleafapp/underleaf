import { describe, it, expect } from "vitest"
import path from "node:path"
import { mkdtempSync, rmSync, mkdirSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import {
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
} from "./commands.ts"
import { denyAllAuthorizer, makeCtx } from "./commands-test-harness.ts"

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

  it("rechecks an ancestor after it is replaced with an escaping symlink", () => {
    const root = mkdtempSync(path.join(tmpdir(), "authorizer-recheck-"))
    const docs = path.join(root, "Documents", "Underleaf")
    const outside = path.join(root, "outside")
    mkdirSync(docs, { recursive: true })
    mkdirSync(outside, { recursive: true })
    const linked = path.join(docs, "linked")
    mkdirSync(linked)
    const target = path.join(linked, "secret.underleaf")
    try {
      const auth = new PathAuthorizer(docs, path.join(root, "userdata"))
      expect(auth.isAuthorized(target)).toBe(true)

      rmSync(linked, { recursive: true, force: true })
      symlinkSync(outside, linked, "dir")

      expect(auth.isAuthorized(target)).toBe(false)
      expect(() => auth.require({ path: target }, "path")).toThrow("Access denied")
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

  it("writeUnderleafFile atomically replaces an authorized path after staging data", async () => {
    const ctx = makeCtx()
    const target = path.join(docs, "a.underleaf")
    await writeUnderleafFile(ctx, { path: target, data: "data" })
    const temporaryPath = ctx.fs.writeFileText.mock.calls[0]?.[0]
    expect(temporaryPath).toMatch(/\/\.a\.underleaf\.[\w-]+\.tmp$/)
    expect(ctx.fs.writeFileText).toHaveBeenCalledWith(temporaryPath, "data")
    expect(ctx.fs.replaceFile).toHaveBeenCalledWith(temporaryPath, target)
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

  it("keeps the destination untouched and removes the staged file when atomic replacement fails", async () => {
    const ctx = makeCtx()
    ctx.fs.replaceFile.mockRejectedValue(new Error("ENOSPC"))
    const target = path.join(docs, "a.underleaf")

    await expect(writeUnderleafFile(ctx, { path: target, data: "replacement" })).rejects.toThrow("Failed to write file: ENOSPC")

    const temporaryPath = ctx.fs.writeFileText.mock.calls[0]?.[0]
    expect(ctx.fs.replaceFile).toHaveBeenCalledWith(temporaryPath, target)
    expect(ctx.fs.unlink).toHaveBeenCalledWith(temporaryPath)
    expect(ctx.fs.writeFileText).not.toHaveBeenCalledWith(target, expect.anything())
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
    })).rejects.toThrow("destination already exists")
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

  it("propagates directory failures instead of claiming paths are unused", async () => {
    const ctx = makeCtx()
    ctx.fs.listFileNames.mockRejectedValue(new Error("ENOENT"))
    await expect(listDirectory(ctx, { path: "/Documents/Underleaf" })).rejects.toThrow()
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
