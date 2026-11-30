import { execFile, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { createWriteStream, accessSync, constants, existsSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import { promisify } from "node:util"
import { app, net } from "electron"
// Electron's fs reads .asar files as folders; removing or moving an installed app needs the plain one.
import { promises as plainFs } from "original-fs"
import type { EngineLocation } from "./engine"

// Auto update. The release is `underleaf@<version>` on npm (what the install
// scripts and `underleaf update` read); the app for each platform is a GitHub
// release asset of the same tag, checked against the release's SHA256SUMS.
// An update first runs the installed CLI's own `underleaf update` (the
// engine), then downloads the app beside the installed one and swaps it in:
// at once on macOS and Linux (a running app can be renamed), on quit on
// Windows (a helper waits for the app to exit). Downloads made here carry no
// quarantine flag, so macOS opens the ad-hoc signed app without a warning.

const run = promisify(execFile)
const { mkdir, rename, rm } = plainFs
const REGISTRY = (process.env.UNDERLEAF_NPM_REGISTRY ?? "https://registry.npmjs.org").replace(/\/$/, "")
const RELEASES = (process.env.UNDERLEAF_RELEASES_URL ?? "https://github.com/underleafapp/underleaf/releases/download").replace(/\/$/, "")
const FIRST_CHECK_MS = 30_000
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000

export function desktopAsset(platform: string = process.platform, arch: string = process.arch): string {
  return `underleaf-desktop-${platform}-${arch}.${platform === "win32" ? "zip" : "tar.gz"}`
}

/** Semver order, with a pre-release before its release (1.2.0-beta.1 < 1.2.0). */
export function compareVersions(a: string, b: string): number {
  const parse = (value: string) => {
    const [core = "", pre] = value.split("-", 2)
    return { parts: core.split(".").map((part) => Number.parseInt(part, 10) || 0), pre }
  }
  const left = parse(a), right = parse(b)
  for (let index = 0; index < 3; index++) {
    const difference = (left.parts[index] ?? 0) - (right.parts[index] ?? 0)
    if (difference !== 0) return Math.sign(difference)
  }
  if (left.pre === right.pre) return 0
  if (left.pre === undefined) return 1
  if (right.pre === undefined) return -1
  return left.pre.localeCompare(right.pre, undefined, { numeric: true })
}

/** The folder that is the installed app: Underleaf.app on macOS, the app folder elsewhere. */
function installRoot(): string {
  return process.platform === "darwin" ? path.resolve(process.execPath, "../../..") : path.dirname(process.execPath)
}

const stagingFolder = (root: string) => path.join(path.dirname(root), ".underleaf-update")
const previousFolder = (root: string) => path.join(path.dirname(root), `.${path.basename(root)}.old`)

export type UpdateResult = { status: "current", version: string } | { status: "ready", version: string } | { status: "unavailable", reason: string }

export interface UpdaterHooks {
  engine(): { location?: EngineLocation, env: NodeJS.ProcessEnv }
  onReady(version: string): void
  onChecking(checking: boolean): void
}

export class Updater {
  ready?: { version: string, staged?: string }
  private running?: Promise<UpdateResult>
  private timer?: NodeJS.Timeout

  constructor(private readonly hooks: UpdaterHooks) {}

  unavailableReason(): string | undefined {
    if (!app.isPackaged) return "Updates are only for the installed app."
    if (process.env.UNDERLEAF_NO_AUTO_UPDATE === "1") return "Updates are turned off (UNDERLEAF_NO_AUTO_UPDATE)."
    if (process.platform === "darwin" && !installRoot().endsWith(".app")) return "This copy of Underleaf is not an app bundle."
    try { accessSync(path.dirname(installRoot()), constants.W_OK) }
    catch { return `Underleaf cannot write to ${path.dirname(installRoot())}; reinstall it with the install script to get updates.` }
    return undefined
  }

  /** Clears what an earlier update left behind and checks now and then from here on. */
  start(): void {
    if (this.unavailableReason()) return
    const root = installRoot()
    void rm(previousFolder(root), { recursive: true, force: true }).catch(() => undefined)
    void rm(stagingFolder(root), { recursive: true, force: true }).catch(() => undefined)
    this.timer = setTimeout(() => {
      void this.check().catch(() => undefined)
      this.timer = setInterval(() => void this.check().catch(() => undefined), CHECK_EVERY_MS)
    }, FIRST_CHECK_MS)
  }

  stop(): void { clearTimeout(this.timer); clearInterval(this.timer) }

  check(): Promise<UpdateResult> {
    this.running ??= this.checkNow().finally(() => { this.running = undefined; this.hooks.onChecking(false) })
    return this.running
  }

  private async checkNow(): Promise<UpdateResult> {
    const reason = this.unavailableReason()
    if (reason) return { status: "unavailable", reason }
    this.hooks.onChecking(true)
    const latest = await latestVersion()
    if (this.ready?.version === latest) return { status: "ready", version: latest }
    if (compareVersions(latest, app.getVersion()) <= 0) return { status: "current", version: app.getVersion() }
    await this.updateEngine()
    this.ready = { version: latest, staged: await stageApp(latest) }
    this.hooks.onReady(latest)
    return { status: "ready", version: latest }
  }

  /** The engine updates itself (Bun, `underleaf update`), the same way it was installed. */
  private async updateEngine(): Promise<void> {
    const { location, env } = this.hooks.engine()
    if (!location || location.bundled) return
    await run(location.file, ["update", "--json"], { env, timeout: 10 * 60_000, windowsHide: true, maxBuffer: 10_000_000 })
      .catch((error: unknown) => console.warn("underleaf update failed:", error))
  }

  /** On Windows the staged app replaces the installed one once this app has exited. */
  applyOnQuit(relaunch: boolean): void {
    const staged = this.ready?.staged
    if (process.platform !== "win32" || !staged || !existsSync(staged)) return
    const root = installRoot()
    const quote = (value: string) => `'${value.replaceAll("'", "''")}'`
    const script = path.join(os.tmpdir(), `underleaf-update-${process.pid}.ps1`)
    writeFileSync(script, [
      "$ErrorActionPreference = 'Stop'",
      `Wait-Process -Id ${process.pid} -ErrorAction SilentlyContinue`,
      `$root = ${quote(root)}; $old = ${quote(previousFolder(root))}; $new = ${quote(staged)}`,
      "if (Test-Path $old) { Remove-Item $old -Recurse -Force }",
      // Helper processes can hold files for a moment after the app exits.
      "for ($try = 0; $try -lt 40; $try++) { try { Move-Item $root $old; break } catch { Start-Sleep -Milliseconds 250 } }",
      "if (Test-Path $root) { exit 1 }",
      "try { Move-Item $new $root } catch { Move-Item $old $root; exit 1 }",
      "Remove-Item $old -Recurse -Force -ErrorAction SilentlyContinue",
      `Remove-Item ${quote(stagingFolder(root))} -Recurse -Force -ErrorAction SilentlyContinue`,
      ...(relaunch ? [`Start-Process (Join-Path $root ${quote(path.basename(process.execPath))})`] : []),
      `Remove-Item ${quote(script)} -Force -ErrorAction SilentlyContinue`,
    ].join("\r\n"))
    spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", script], { detached: true, stdio: "ignore", windowsHide: true }).unref()
    this.ready = undefined
  }
}

async function latestVersion(): Promise<string> {
  const response = await net.fetch(`${REGISTRY}/underleaf/latest`, { headers: { Accept: "application/json" } })
  if (!response.ok) throw new Error(`The registry answered ${response.status}.`)
  const { version } = await response.json() as { version?: unknown }
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error("The registry gave no version.")
  return version
}

/** Downloads, verifies and unpacks the app for this platform; on macOS and Linux also swaps it in. Returns the staged folder on Windows. */
async function stageApp(version: string): Promise<string | undefined> {
  const root = installRoot()
  const staging = stagingFolder(root)
  const asset = desktopAsset()
  await rm(staging, { recursive: true, force: true })
  await mkdir(staging, { recursive: true })
  try {
    const sums = await net.fetch(`${RELEASES}/cli-v${version}/SHA256SUMS`)
    if (!sums.ok) throw new Error(`No checksums for ${version} (${sums.status}).`)
    const expected = (await sums.text()).split("\n").map((line) => line.trim().split(/\s+/)).find(([, name]) => name === asset || name === `*${asset}`)?.[0]
    if (!expected) throw new Error(`The ${version} release has no ${asset}.`)

    const archive = path.join(staging, asset)
    const response = await net.fetch(`${RELEASES}/cli-v${version}/${asset}`)
    if (!response.ok || !response.body) throw new Error(`Could not download ${asset} (${response.status}).`)
    const hash = createHash("sha256")
    const hashing = new Transform({ transform(chunk: Buffer, _encoding, done) { hash.update(chunk); done(null, chunk) } })
    await pipeline(Readable.fromWeb(response.body as import("node:stream/web").ReadableStream), hashing, createWriteStream(archive))
    if (hash.digest("hex") !== expected.toLowerCase()) throw new Error(`${asset} does not match its checksum.`)

    // bsdtar (macOS, Windows 10+) and GNU tar both unpack these; on Windows use the system's own bsdtar,
    // which reads .zip (a GNU tar from Git can come first on PATH).
    const tar = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar"
    await run(tar, [process.platform === "win32" ? "-xf" : "-xzf", archive, "-C", staging], { windowsHide: true })
    await rm(archive, { force: true })
    const unpacked = path.join(staging, path.basename(root))
    const binary = process.platform === "darwin" ? path.join(unpacked, "Contents", "MacOS", path.basename(process.execPath)) : path.join(unpacked, path.basename(process.execPath))
    if (!existsSync(binary)) throw new Error(`${asset} does not hold ${path.relative(staging, binary)}.`)
    if (process.platform === "win32") return unpacked

    const previous = previousFolder(root)
    await rm(previous, { recursive: true, force: true })
    await rename(root, previous)
    try { await rename(unpacked, root) }
    catch (error) { await rename(previous, root).catch(() => undefined); throw error }
    await rm(staging, { recursive: true, force: true })
    return undefined
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}
