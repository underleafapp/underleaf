import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { launchCommand, npmShimScript, parseRegQuery, windowsExtraPath, fnmFolders } from "./windows-shim"
import { findOnPath } from "./host"

/** The shim `npm install -g @anthropic-ai/claude-code` writes (cmd-shim). */
const CLAUDE_SHIM = [
  "@ECHO off",
  "GOTO start",
  ":find_dp0",
  "SET dp0=%~dp0",
  "EXIT /b",
  ":start",
  "SETLOCAL",
  "CALL :find_dp0",
  "",
  "IF EXIST \"%dp0%\\node.exe\" (",
  "  SET \"_prog=%dp0%\\node.exe\"",
  ") ELSE (",
  "  SET \"_prog=node\"",
  "  SET PATHEXT=%PATHEXT:;.JS;=;%",
  ")",
  "",
  "endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  \"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js\" %*",
  "",
].join("\r\n")

let directory: string
let script: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "underleaf-shim-"))
  script = path.join(directory, "node_modules", "@anthropic-ai", "claude-code", "cli.js")
  await mkdir(path.dirname(script), { recursive: true })
  await writeFile(script, "")
})
afterEach(async () => { await rm(directory, { recursive: true, force: true }) })

describe("npm .cmd shims", () => {
  it("finds the script a current npm shim runs", async () => {
    await writeFile(path.join(directory, "claude.cmd"), CLAUDE_SHIM)
    expect(await npmShimScript(path.join(directory, "claude.cmd"))).toBe(script)
  })

  it("reads the older %~dp0 form", async () => {
    await writeFile(path.join(directory, "claude.cmd"), "@\"%~dp0\\node.exe\"  \"%~dp0\\node_modules\\@anthropic-ai\\claude-code\\cli.js\" %*\r\n")
    expect(await npmShimScript(path.join(directory, "claude.cmd"))).toBe(script)
  })

  it("rejects a .cmd that is not an npm shim, or whose script is gone", async () => {
    await writeFile(path.join(directory, "other.cmd"), "@echo off\r\nstart something.exe %*\r\n")
    expect(await npmShimScript(path.join(directory, "other.cmd"))).toBeUndefined()
    await writeFile(path.join(directory, "stale.cmd"), CLAUDE_SHIM.replace("claude-code", "removed-package"))
    expect(await npmShimScript(path.join(directory, "stale.cmd"))).toBeUndefined()
  })

  it("runs the script with the Node beside the shim, else the one on PATH", async () => {
    const shim = path.join(directory, "claude.cmd")
    await writeFile(shim, CLAUDE_SHIM)
    expect(await launchCommand(shim, async () => "C:\\Program Files\\nodejs\\node.exe")).toEqual(["C:\\Program Files\\nodejs\\node.exe", script])
    expect(await launchCommand(shim, async () => undefined)).toBeUndefined()
    await writeFile(path.join(directory, "node.exe"), "")
    expect(await launchCommand(shim, async () => "C:\\elsewhere\\node.exe")).toEqual([path.join(directory, "node.exe"), script])
  })

  it("starts any other executable as it is", async () => {
    expect(await launchCommand("C:\\tools\\claude.exe", async () => undefined)).toEqual(["C:\\tools\\claude.exe"])
    expect(await launchCommand("/usr/local/bin/claude", async () => undefined)).toEqual(["/usr/local/bin/claude"])
  })
})

describe("the PATH saved in the registry", () => {
  it("reads a value from reg query output", () => {
    const output = "\r\nHKEY_CURRENT_USER\\Environment\r\n    Path    REG_EXPAND_SZ    %USERPROFILE%\\AppData\\Roaming\\npm;C:\\Tools\r\n\r\n"
    expect(parseRegQuery(output, "Path")).toBe("%USERPROFILE%\\AppData\\Roaming\\npm;C:\\Tools")
    expect(parseRegQuery(output, "Other")).toBeUndefined()
  })

  it("expands variables case-insensitively and adds npm's global folder", async () => {
    const env = { USERPROFILE: "C:\\Users\\a", APPDATA: "C:\\Users\\a\\AppData\\Roaming" }
    const folders = await windowsExtraPath(env, async (key) => key.startsWith("HKCU") ? "%userprofile%\\bin;;%MISSING%\\x" : undefined)
    expect(folders).toEqual(["C:\\Users\\a\\bin", "%MISSING%\\x", "C:\\Users\\a\\AppData\\Roaming\\npm"])
  })
})

describe("findOnPath on Windows", () => {
  it("finds an npm shim installed after this process started", async () => {
    const shim = path.join(directory, "claude.cmd")
    await writeFile(shim, CLAUDE_SHIM)
    const found = await findOnPath("claude", { PATH: "C:\\Windows" }, "win32", async () => [directory])
    expect(found).toBe(shim)
  })

  it("does not look beyond PATH on other platforms", async () => {
    let asked = false
    const found = await findOnPath("claude", { PATH: "/nowhere" }, "darwin", async () => { asked = true; return [directory] })
    expect(found).toBeUndefined()
    expect(asked).toBe(false)
  })
})

describe("fnm", () => {
  it("lists the default alias, then installed versions newest first", async () => {
    const root = path.join(directory, "AppData", "fnm")
    for (const version of ["v9.11.2", "v22.11.0", "v20.18.1"]) await mkdir(path.join(root, "node-versions", version, "installation"), { recursive: true })
    expect(await fnmFolders({ appdata: path.join(directory, "AppData") })).toEqual([
      path.join(root, "aliases", "default"),
      path.join(root, "node-versions", "v22.11.0", "installation"),
      path.join(root, "node-versions", "v20.18.1", "installation"),
      path.join(root, "node-versions", "v9.11.2", "installation"),
    ])
  })

  it("finds a Codex installed with fnm's npm, which only the shell's PATH holds", async () => {
    const installation = path.join(directory, "fnm", "node-versions", "v22.11.0", "installation")
    const codex = path.join(installation, "node_modules", "@openai", "codex", "bin", "codex.js")
    await mkdir(path.dirname(codex), { recursive: true })
    await writeFile(codex, "")
    await writeFile(path.join(installation, "codex.cmd"), CLAUDE_SHIM.replace("@anthropic-ai\\claude-code\\cli.js", "@openai\\codex\\bin\\codex.js"))
    const found = await findOnPath("codex", { Path: "C:\\Windows", FNM_DIR: path.join(directory, "fnm") }, "win32", fnmFolders)
    expect(found).toBe(path.join(installation, "codex.cmd"))
  })
})
