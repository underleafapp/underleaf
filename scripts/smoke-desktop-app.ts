#!/usr/bin/env bun
// Smoke-tests a packaged desktop app (scripts/build-desktop-app.ts): launches
// it with a scratch library and the given engine (an `underleaf` executable),
// and checks that the app starts the engine on its library and that the
// engine serves the editor's home screen while the app keeps running. On
// macOS and Linux the engine is started through a small wrapper that writes
// down the address it serves. Linux needs a display (CI runs it under
// xvfb-run) and WebKitGTK.
//
//   bun scripts/smoke-desktop-app.ts --app dist-desktop/Underleaf.app --engine ~/.underleaf/bin/underleaf
import { spawn } from "node:child_process"
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { parseArgs } from "node:util"

const { values } = parseArgs({ options: { app: { type: "string" }, engine: { type: "string" }, timeout: { type: "string" } } })
if (!values.app || !values.engine) throw new Error("Pass --app <Underleaf.app or Underleaf folder> and --engine <underleaf executable>.")
const bundle = path.resolve(values.app)
const executable = process.platform === "darwin" ? path.join(bundle, "Contents", "MacOS", "Underleaf")
  : path.join(bundle, process.platform === "win32" ? "Underleaf.exe" : "underleaf-desktop")
const deadline = Date.now() + Number(values.timeout ?? 120_000)

const scratch = await mkdtemp(path.join(os.tmpdir(), "underleaf-desktop-smoke-"))
const engineLog = path.join(scratch, "engine.log")
let engine = path.resolve(values.engine)
if (process.platform !== "win32") {
  // The wrapper keeps the engine's output flowing to the app and copies it to a file.
  const wrapper = path.join(scratch, "engine.sh")
  await writeFile(wrapper, `#!/bin/sh\n"${engine}" "$@" 2>&1 | tee -a "${engineLog}"\n`)
  await chmod(wrapper, 0o755)
  engine = wrapper
}
const userData = path.join(scratch, "user-data")
let output = ""
const child = spawn(executable, [], {
  env: {
    ...process.env,
    UNDERLEAF_ENGINE: engine,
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
  if (exited !== undefined) throw new Error(`The app exited (${exited}) before the engine served.`)
  if (Date.now() > deadline) throw new Error("Timed out waiting for the engine.")
}

try {
  // 1. The app makes its library and starts the engine on it.
  while (!(await stat(path.join(userData, "Documents")).catch(() => undefined))) { check(); await pause(500) }
  if (process.platform === "win32") {
    await pause(15_000)
    check()
    process.stdout.write("Desktop app OK: running with its library (win32)\n")
  } else {
    // 2. The engine serves the home screen.
    let address: string | undefined
    while (!address) {
      check()
      address = /http:\/\/(?:127\.0\.0\.1|localhost):\d+\/?\S*/.exec(await readFile(engineLog, "utf8").catch(() => ""))?.[0]
      if (!address) await pause(500)
    }
    const page = await fetch(address).then((response) => response.text())
    if (!page.includes("__UNDERLEAF_LOCAL__")) throw new Error(`${address} is not the editor's home screen.`)
    await pause(3000)
    check()
    process.stdout.write(`Desktop app OK: engine at ${address} (${process.platform})\n`)
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n--- app output ---\n${output}\n`)
  process.exitCode = 1
} finally {
  child.kill()
  for (let tries = 0; exited === undefined && tries < 40; tries++) await pause(250)
  if (exited === undefined) child.kill("SIGKILL")
  await rm(scratch, { recursive: true, force: true }).catch(() => undefined)
}
