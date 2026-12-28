#!/usr/bin/env bun
// Smoke-tests a packaged desktop app (scripts/build-desktop-app.ts): launches it with a scratch
// library, checks that it starts, makes its library and keeps running, then starts the
// `underleaf-mcp` that ships beside it, checks it answers an MCP `initialize` over stdio, and has it
// print a PDF headless (`underleaf_document` `export_pdf`, with the app beside it, while the app runs).
// Linux needs a display (CI runs it under xvfb-run).
//
//   bun scripts/smoke-desktop-app.ts --app dist-desktop/Underleaf.app
import { spawn } from "node:child_process"
import { realpathSync } from "node:fs"
import { mkdtemp, readFile, rm, stat } from "node:fs/promises"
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

// The long form of the path: Windows runners name the temp folder with an 8.3 short name (RUNNER~1),
// which the MCP server's root (resolved to its long form) does not contain.
const scratch = realpathSync.native(await mkdtemp(path.join(os.tmpdir(), "underleaf-desktop-smoke-")))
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

/** Calls tools on the MCP server beside the app, one after another; resolves their results. */
function callMcp(root: string, calls: { name: string; arguments: Record<string, unknown> }[]): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const server = spawn(mcp, ["--root", root], { stdio: ["pipe", "pipe", "inherit"] })
    const send = (message: unknown) => server.stdin.write(`${JSON.stringify(message)}\n`)
    const results: unknown[] = []
    let buffered = ""
    const timer = setTimeout(() => { server.kill(); reject(new Error(`underleaf-mcp did not finish its tool calls: ${buffered}`)) }, 240_000)
    const next = () => {
      const call = calls[results.length]
      if (!call) { clearTimeout(timer); server.stdin.end(); resolve(results); return }
      send({ jsonrpc: "2.0", id: results.length + 2, method: "tools/call", params: call })
    }
    server.stdout.on("data", (chunk: Buffer) => {
      buffered += chunk.toString()
      let end: number
      while ((end = buffered.indexOf("\n")) >= 0) {
        const line = buffered.slice(0, end)
        buffered = buffered.slice(end + 1)
        const message = JSON.parse(line) as { id?: number; result?: { isError?: boolean; structuredContent?: unknown; content?: { text?: string }[] } }
        if (message.id === 1) { send({ jsonrpc: "2.0", method: "notifications/initialized" }); next(); continue }
        if (typeof message.id !== "number") continue
        if (message.result?.isError) { clearTimeout(timer); server.kill(); reject(new Error(`Tool call failed: ${message.result.content?.[0]?.text}`)); return }
        results.push(message.result?.structuredContent)
        next()
      }
    })
    server.once("error", (error) => { clearTimeout(timer); reject(error) })
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "0" } } })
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
  // 4. The MCP server prints a PDF with the app beside it, headless, while the app is open.
  const target = { kind: "local", path: "smoke.underleaf" }
  const [, layout, preview, sheet, printed] = await callMcp(scratch, [
    { name: "underleaf_document", arguments: { action: "create", open: false, scope: { kind: "local", rootPath: scratch }, fileName: "smoke", title: "Smoke", markdown: "---\ncover: true\ntitle: Smoke\n---\n\n# Results\n\nA PDF printed with $e^{i\\pi} + 1 = 0$.\n\n```mermaid\ngraph LR; A-->B\n```" } },
    { name: "underleaf_read", arguments: { action: "document_layout", target, quality: true } },
    { name: "underleaf_read", arguments: { action: "document_preview", target, pages: [2, 1, 2] } },
    { name: "underleaf_read", arguments: { action: "document_preview", target, pages: [2, 1], contactSheet: true } },
    { name: "underleaf_document", arguments: { action: "export_pdf", target, outputPath: "smoke.pdf" } },
  ]) as [unknown, { pageCount: number; errors: number; reviewPages: number[] }, { pages: number[] }, { pages: number[]; contactSheet: boolean }, { pageCount?: number }]
  if (layout.errors !== 0 || !Array.isArray(layout.reviewPages)) throw new Error(`Unexpected print quality: ${JSON.stringify(layout)}`)
  if (layout.pageCount < 2 || layout.pageCount !== printed.pageCount || preview.pages.join() !== "2,1" || sheet.pages.join() !== "2,1" || !sheet.contactSheet) {
    throw new Error(`Unexpected layout or previews: ${JSON.stringify({ pages: layout.pageCount, preview, sheet })}`)
  }
  const pdf = await readFile(path.join(scratch, "smoke.pdf"))
  if (pdf.subarray(0, 5).toString() !== "%PDF-" || !printed?.pageCount) throw new Error(`The exported PDF is not right: ${JSON.stringify(printed)}`)
  process.stdout.write(`Desktop app OK: running, with its library and MCP server, and printed a ${printed.pageCount}-page PDF headless (${process.platform})\n`)
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n--- app output ---\n${output}\n`)
  process.exitCode = 1
} finally {
  child.kill()
  for (let tries = 0; exited === undefined && tries < 40; tries++) await pause(250)
  if (exited === undefined) child.kill("SIGKILL")
  await rm(scratch, { recursive: true, force: true }).catch(() => undefined)
}
