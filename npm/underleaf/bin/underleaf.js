#!/usr/bin/env node
"use strict"
// Launcher for the npm package: runs the self-contained Underleaf executable
// from the platform package npm installed beside it (an optionalDependency).
const { spawn } = require("node:child_process")
const path = require("node:path")
const { PLATFORMS } = require("../platforms.json")

function isMusl() {
  if (process.platform !== "linux") return false
  try {
    const report = process.report && process.report.getReport()
    const header = report && (typeof report === "string" ? JSON.parse(report) : report).header
    return Boolean(header) && !header.glibcVersionRuntime
  } catch {
    return false
  }
}

function executable() {
  const libc = isMusl() ? "musl" : "glibc"
  const platform = PLATFORMS.find(entry => entry.os === process.platform && entry.cpu === process.arch && (entry.os !== "linux" || entry.libc === libc))
  if (!platform) {
    throw new Error(`Underleaf has no build for ${process.platform}-${process.arch}${process.platform === "linux" ? ` (${libc})` : ""}. Supported: ${PLATFORMS.map(entry => entry.package.replace("underleaf-", "")).join(", ")}.`)
  }
  let directory
  try {
    directory = path.dirname(require.resolve(`${platform.package}/package.json`))
  } catch {
    throw new Error(`The ${platform.package} package is missing. Reinstall with optional dependencies enabled: npm install -g underleaf (without --no-optional / --omit=optional).`)
  }
  return path.join(directory, "bin", process.platform === "win32" ? "underleaf.exe" : "underleaf")
}

let file
try {
  file = executable()
} catch (error) {
  process.stderr.write(`${error.message}\n`)
  process.exit(1)
}

const child = spawn(file, process.argv.slice(2), {
  stdio: "inherit",
  windowsHide: false,
  // Tells `underleaf update` to update through npm instead of replacing the file.
  env: { ...process.env, UNDERLEAF_INSTALL_METHOD: "npm" },
})
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => { if (child.exitCode === null) child.kill(signal) })
}
child.on("error", error => {
  process.stderr.write(`Could not start Underleaf (${file}): ${error.message}\n`)
  process.exit(1)
})
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  else process.exit(code ?? 1)
})
