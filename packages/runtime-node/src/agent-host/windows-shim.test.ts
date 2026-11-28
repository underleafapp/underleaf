import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { launchCommand, npmShimScript } from "./windows-shim"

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
