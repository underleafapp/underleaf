#!/usr/bin/env bun
// Smoke-tests a packaged desktop app (scripts/build-desktop-app.ts): launches it with a scratch
// library, checks that it starts, makes its library and keeps running, then starts the
// `underleaf-mcp` that ships beside it and checks it answers an MCP `initialize` over stdio.
// Linux needs a display (CI runs it under xvfb-run) and WebKitGTK.
//
//   bun scripts/smoke-desktop-app.ts --app dist-desktop/Underleaf.app
import { spawn } from "node:child_process"
import { mkdtemp, rm, stat } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { parseArgs } from "node:util"

const { values } = parseArgs({ options: { app: { type: "string" }, timeout: { type: "string" } } })
if (!values.app) throw new Error("Pass --app <Underleaf.app or Underleaf folder>.")
const bundle = path.resolve(values.app)
const folder = process.platform === "darwin" ? path.join(bundle, "Contents", "MacOS") : bundle
const executable = path.join(folder, process.platform === "darwin" ? "Underleaf" : process.platform === "win32" ? "Underleaf.exe" : "underleaf-desktop")
const mcp = path.join(folder, process.platform === "win32" ? "underleaf-mcp.exe" : "underleaf-mcp")
const deadline = Date.now() + Number(values.timeout ?? 120_000)

const scratch = await mkdtemp(path.join(os.tmpdir(), "underleaf-desktop-smoke-"))
const userData = path.join(scratch, "user-data")
let output = ""
const child = spawn(executable, [], {
  env: {
    ...process.env,
    UNDERLEAF_USER_DATA: userData,
    UNDERLEAF_CONFIG_DIR: path.join(scratch, "config"),
    UNDERLEAF_NO_AUTO_UPDATE: "1",
    DO_NOT_TRACK: "1",
  },
  stdio: ["ignore", "pipe", "pipe"],
})
child.stdout.on("data", (chunk: Buffer) => { output = (output + chunk.toString()).slice(-8000) })
child.stderr.on("data", (chunk: Buffer) => { output = (output + chunk.toString()).slice(-8000) })
let exited: number | null | undefined
child.once("exit", (code) => { exited = code })

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
function check(): void {
  if (exited !== undefined) throw new Error(`The app exited (${exited}) before it was up.`)
  if (Date.now() > deadline) throw new Error("Timed out waiting for the app.")
}

/** Starts the MCP server and resolves its answer to `initialize`. */
function initializeMcp(root: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = spawn(mcp, ["--root", root], { stdio: ["pipe", "pipe", "inherit"] })
    let text = ""
    const timer = setTimeout(() => { server.kill(); reject(new Error(`underleaf-mcp did not answer initialize: ${text}`)) }, 20_000)
    server.stdout.on("data", (chunk: Buffer) => {
      text += chunk.toString()
      if (text.includes("\n")) { clearTimeout(timer); server.kill(); resolve(text) }
    })
    server.once("error", (error) => { clearTimeout(timer); reject(error) })
    server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } } })}\n`)
  })
}

try {
  // 1. The app makes its library.
  while (!(await stat(path.join(userData, "Documents")).catch(() => undefined))) { check(); await pause(500) }
  // 2. It keeps running with its window up.
  await pause(process.platform === "win32" ? 15_000 : 5_000)
  check()
  // 3. The headless MCP server beside it answers.
  const answer = await initializeMcp(path.join(userData, "Documents"))
  if (!answer.includes('"serverInfo"')) throw new Error(`Unexpected MCP answer: ${answer}`)
  process.stdout.write(`Desktop app OK: running, with its library and MCP server (${process.platform})\n`)
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n--- app output ---\n${output}\n`)
  process.exitCode = 1
} finally {
  child.kill()
  for (let tries = 0; exited === undefined && tries < 40; tries++) await pause(250)
  if (exited === undefined) child.kill("SIGKILL")
  await rm(scratch, { recursive: true, force: true }).catch(() => undefined)
}
