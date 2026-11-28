import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import { access, mkdir, readdir, readFile } from "node:fs/promises"
import { constants } from "node:fs"
import path from "node:path"
import type { Browser, BrowserType, LaunchOptions } from "playwright"
import type { OperationContext } from "@underleaf/application-core/render"
import { RuntimeError } from "../errors"
import { withFileLock } from "../files/lock"
import { isStandaloneBinary, standaloneFile, standaloneWorkerEnvironment } from "../standalone"

const require = createRequire(import.meta.url)
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000
/** Installed browsers that Playwright can drive without a download, fastest first. */
const SYSTEM_CHANNELS = ["chrome", "msedge"] as const

export interface MermaidBrowserOptions {
  /** An explicit Chromium executable. When set, nothing else is tried. */
  executablePath?: string
  /** Where Underleaf keeps the headless shell it downloads on first use. Without it, nothing is downloaded. */
  browsersDirectory?: string
}

/**
 * Printing (PDF, PNG, email bodies) needs a real browser. Prefer browsers that are
 * already on disk, and download Playwright's headless shell only when none is available.
 */
export async function launchMermaidBrowser(options: MermaidBrowserOptions, context?: OperationContext): Promise<Browser> {
  const { chromium } = await import("playwright")
  if (options.executablePath) return chromium.launch({ headless: true, executablePath: options.executablePath })

  const downloaded = options.browsersDirectory ? await installedHeadlessShell(options.browsersDirectory) : undefined
  const candidates: LaunchOptions[] = [
    ...(downloaded ? [{ executablePath: downloaded }] : []),
    // Playwright's own browser cache, present for anyone who ran `playwright install`.
    {},
    ...SYSTEM_CHANNELS.map(channel => ({ channel })),
  ]
  const failures: unknown[] = []
  for (const candidate of candidates) {
    const browser = await tryLaunch(chromium, candidate, failures)
    if (browser) return browser
  }

  if (!options.browsersDirectory) {
    throw new RuntimeError("CAPABILITY_UNAVAILABLE", "No Chromium-based browser is available for printing. Install Google Chrome, or set a Chromium executable path.", { cause: new AggregateError(failures) })
  }
  const executablePath = await downloadHeadlessShell(options.browsersDirectory, context)
  return chromium.launch({ headless: true, executablePath })
}

async function tryLaunch(chromium: BrowserType, options: LaunchOptions, failures: unknown[]): Promise<Browser | undefined> {
  try { return await chromium.launch({ headless: true, ...options }) }
  catch (error) { failures.push(error); return undefined }
}

/** The headless-shell revision pinned by the bundled Playwright. */
async function pinnedRevision(): Promise<string> {
  const manifestPath = standaloneFile("playwrightBrowsers")
    ?? path.join(path.dirname(createRequire(require.resolve("playwright/package.json")).resolve("playwright-core/package.json")), "browsers.json")
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as { browsers: { name: string; revision: string }[] }
  const shell = manifest.browsers.find(browser => browser.name === "chromium-headless-shell")
  if (!shell) throw new RuntimeError("CAPABILITY_UNAVAILABLE", "This Playwright build does not list a headless Chromium shell.")
  return shell.revision
}

/** Find a completed install of the pinned shell; partial downloads lack Playwright's completion marker. */
export async function installedHeadlessShell(browsersDirectory: string): Promise<string | undefined> {
  const installation = path.join(browsersDirectory, `chromium_headless_shell-${await pinnedRevision()}`)
  try { await access(path.join(installation, "INSTALLATION_COMPLETE")) }
  catch { return undefined }
  const executable = process.platform === "win32" ? "chrome-headless-shell.exe" : "chrome-headless-shell"
  for (const entry of await readdir(installation, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const candidate = path.join(installation, entry.name, executable)
    try { await access(candidate, constants.X_OK); return candidate }
    catch { /* Try the next platform directory. */ }
  }
  return undefined
}

export async function downloadHeadlessShell(browsersDirectory: string, context?: OperationContext): Promise<string> {
  await mkdir(browsersDirectory, { recursive: true, mode: 0o700 })
  // Concurrent renders share one download; later ones find the finished install.
  return withFileLock(path.join(browsersDirectory, "headless-shell-install"), async () => {
    const existing = await installedHeadlessShell(browsersDirectory)
    if (existing) return existing
    context?.onProgress?.({ completed: 0, total: 1, message: "Downloading the diagram renderer (first use only)" })
    await runPlaywrightInstall(browsersDirectory, context?.signal)
    const installed = await installedHeadlessShell(browsersDirectory)
    if (!installed) throw new RuntimeError("CAPABILITY_UNAVAILABLE", "The diagram renderer download finished, but its browser could not be found.")
    context?.onProgress?.({ completed: 1, total: 1, message: "Downloaded the diagram renderer" })
    return installed
  }, { signal: context?.signal, timeoutMs: DOWNLOAD_TIMEOUT_MS })
}

function runPlaywrightInstall(browsersDirectory: string, signal?: AbortSignal): Promise<void> {
  // The single-file executable has no Playwright CLI on disk; it installs in its own role.
  const standalone = isStandaloneBinary()
  const args = standalone ? [] : [path.join(path.dirname(require.resolve("playwright/package.json")), "cli.js"), "install", "--no-progress", "chromium-headless-shell"]
  const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browsersDirectory }
  return new Promise((resolve, reject) => {
    let output = ""
    const child = spawn(process.execPath, args, {
      env: standalone ? standaloneWorkerEnvironment("playwright-install", env) : env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    })
    const collect = (chunk: Buffer) => { output = (output + chunk.toString("utf8")).slice(-4000) }
    child.stdout.on("data", collect)
    child.stderr.on("data", collect)
    const timer = setTimeout(() => stop(new RuntimeError("TIMEOUT", "Downloading the diagram renderer took too long. Check the connection and retry.", { retryable: true })), DOWNLOAD_TIMEOUT_MS)
    const abort = () => stop(new RuntimeError("CANCELLED", "Downloading the diagram renderer was cancelled.", { cause: signal?.reason }))
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener("abort", abort)
      if (error) reject(error)
      else resolve()
    }
    const stop = (error: Error) => { child.kill(); finish(error) }
    child.once("error", cause => finish(new RuntimeError("CAPABILITY_UNAVAILABLE", "The diagram renderer installer could not start.", { cause })))
    child.once("exit", code => finish(code === 0
      ? undefined
      : new RuntimeError("CAPABILITY_UNAVAILABLE", "The diagram renderer could not be downloaded. Check the connection and retry, or install Google Chrome.", { retryable: true, details: { output: output.trim() } })))
    signal?.addEventListener("abort", abort, { once: true })
    if (signal?.aborted) abort()
  })
}
