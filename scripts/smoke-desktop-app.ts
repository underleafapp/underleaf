#!/usr/bin/env bun
// Smoke-tests a packaged desktop app (scripts/build-desktop-app.ts): launches
// it with a scratch library and the given engine (an `underleaf` executable),
// then checks over the Chrome DevTools protocol that the window reached the
// engine's home screen and that the page sees the app's bridge. Linux needs a
// display (CI runs it under xvfb-run).
//
//   bun scripts/smoke-desktop-app.ts --app dist-desktop/Underleaf.app --engine ~/.underleaf/bin/underleaf
import { spawn } from "node:child_process"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { parseArgs } from "node:util"

const { values } = parseArgs({ options: { app: { type: "string" }, engine: { type: "string" }, timeout: { type: "string" } } })
if (!values.app || !values.engine) throw new Error("Pass --app <Underleaf.app or Underleaf folder> and --engine <underleaf executable>.")
const bundle = path.resolve(values.app)
const executable = process.platform === "darwin" ? path.join(bundle, "Contents", "MacOS", "Underleaf")
  : path.join(bundle, process.platform === "win32" ? "Underleaf.exe" : "underleaf-desktop")
const deadline = Date.now() + Number(values.timeout ?? 120_000)
const port = 9300 + Math.floor(Math.random() * 500)

const scratch = await mkdtemp(path.join(os.tmpdir(), "underleaf-desktop-smoke-"))
let output = ""
const child = spawn(executable, [`--remote-debugging-port=${port}`, ...(process.platform === "linux" ? ["--no-sandbox"] : [])], {
  env: {
    ...process.env,
    UNDERLEAF_ENGINE: path.resolve(values.engine),
    UNDERLEAF_USER_DATA: path.join(scratch, "user-data"),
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
  if (exited !== undefined) throw new Error(`The app exited (${exited}) before the editor loaded.`)
  if (Date.now() > deadline) throw new Error("Timed out waiting for the editor.")
}

async function evaluate(socketUrl: string, expression: string): Promise<unknown> {
  const socket = new WebSocket(socketUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  try {
    const reply = await new Promise<{ result?: { result?: { value?: unknown } } }>((resolve) => {
      socket.onmessage = (event) => resolve(JSON.parse(String(event.data)))
      socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true, awaitPromise: true } }))
    })
    return reply.result?.result?.value
  } finally {
    socket.close()
  }
}

try {
  // 1. The window leaves the status page for the engine's address.
  let page: { url: string, webSocketDebuggerUrl: string } | undefined
  while (!page) {
    check()
    const pages = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json() as Promise<{ type: string, url: string, webSocketDebuggerUrl: string }[]>).catch(() => [])
    page = pages.find((entry) => entry.type === "page" && /^http:\/\/127\.0\.0\.1:\d+\//.test(entry.url))
    if (!page) await pause(500)
  }

  // 2. The home screen renders, and the page sees the app.
  let state: { home?: boolean, platform?: unknown, classes?: string, print?: string } = {}
  while (!state.home) {
    check()
    state = await evaluate(page.webSocketDebuggerUrl, `({
      home: /new document/i.test(document.body.innerText),
      platform: window.__UNDERLEAF_APP__ && window.__UNDERLEAF_APP__.platform,
      classes: document.documentElement.className,
      print: typeof (window.__UNDERLEAF_APP__ && window.__UNDERLEAF_APP__.print),
    })`).catch(() => undefined) as typeof state | undefined ?? {}
    if (!state.home) await pause(500)
  }
  if (state.platform !== process.platform) throw new Error(`The page sees platform ${String(state.platform)}, not ${process.platform}: the preload did not run.`)
  if (state.print !== "function") throw new Error("The page has no print bridge.")
  if (!state.classes?.includes("desktop-app")) throw new Error("The page is not marked as the desktop app.")
  if (process.platform === "darwin" && !state.classes.includes("mac-app")) throw new Error("The macOS page has no mac-app title bar mark.")
  process.stdout.write(`Desktop app OK: ${page.url} (${process.platform}, ${state.classes})\n`)
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n--- app output ---\n${output}\n`)
  process.exitCode = 1
} finally {
  child.kill()
  for (let tries = 0; exited === undefined && tries < 40; tries++) await pause(250)
  if (exited === undefined) child.kill("SIGKILL")
  await rm(scratch, { recursive: true, force: true }).catch(() => undefined)
}
