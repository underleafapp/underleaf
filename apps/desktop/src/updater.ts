/**
 * Updates from the latest GitHub release, every 6 hours (`UNDERLEAF_NO_AUTO_UPDATE=1` turns it off).
 * The release's `underleaf-desktop-<os>-<cpu>` archive is checked against SHA256SUMS and unpacked
 * beside the installed app; once the app has quit, a small script swaps it in (and relaunches it
 * when the person chose Restart). A running Chromium app loads its helpers from its own folder,
 * so the folder is never replaced while the app runs.
 */
import { spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { createWriteStream, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { app } from "electron"

const LATEST = process.env.UNDERLEAF_LATEST_RELEASE_URL ?? "https://api.github.com/repos/underleafapp/underleaf/releases/latest"
const RELEASES = (process.env.UNDERLEAF_RELEASES_URL ?? "https://github.com/underleafapp/underleaf/releases/download").replace(/\/+$/, "")
export const FIRST_CHECK_MS = 30_000
export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000

export function desktopAsset(): string {
  const arch = process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "x64" : process.arch
  return `underleaf-desktop-${process.platform}-${arch}.${process.platform === "win32" ? "zip" : "tar.gz"}`
}

export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core, pre] = v.split(/-(.*)/s)
    return { parts: core!.split(".").map((p) => Number.parseInt(p, 10) || 0), pre }
  }
  const l = parse(a)
  const r = parse(b)
  for (let i = 0; i < 3; i += 1) {
    const d = (l.parts[i] ?? 0) - (r.parts[i] ?? 0)
    if (d !== 0) return Math.sign(d)
  }
  if (!l.pre && !r.pre) return 0
  if (!l.pre) return 1
  if (!r.pre) return -1
  const x = l.pre.split(".")
  const y = r.pre.split(".")
  for (let i = 0; i < Math.min(x.length, y.length); i += 1) {
    const m = Number(x[i])
    const n = Number(y[i])
    const d = Number.isFinite(m) && Number.isFinite(n) ? m - n : x[i]!.localeCompare(y[i]!)
    if (d !== 0) return Math.sign(d)
  }
  return Math.sign(x.length - y.length)
}

export function versionOf(tag: string): string | null {
  const version = tag.replace(/^v/, "")
  return /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version) ? version : null
}

/** The installed app: `Underleaf.app` on macOS, the folder that holds the executable elsewhere. */
function installRoot(): string {
  const exe = process.execPath
  return process.platform === "darwin" ? path.resolve(exe, "../../..") : path.dirname(exe)
}

/** What starts the app: on Linux the `underleaf-desktop` script beside the Electron binary (it adds `--no-sandbox`). */
const launcher = () => (process.platform === "linux" ? "underleaf-desktop" : path.basename(process.execPath))

const staging = (root: string) => path.join(path.dirname(root), ".underleaf-update")
const previous = (root: string) => path.join(path.dirname(root), `.${path.basename(root)}.old`)

export function unavailableReason(): string | null {
  if (!app.isPackaged) return "Updates are only for the installed app."
  if (process.env.UNDERLEAF_NO_AUTO_UPDATE === "1") return "Updates are turned off (UNDERLEAF_NO_AUTO_UPDATE)."
  const root = installRoot()
  if (process.platform === "darwin" && !root.endsWith(".app")) return "This copy of Underleaf is not an app bundle."
  const probe = path.join(path.dirname(root), `.underleaf-write-test-${process.pid}`)
  try {
    writeFileSync(probe, "")
    rmSync(probe, { force: true })
    return null
  } catch {
    return `Underleaf cannot write to ${path.dirname(root)}; reinstall it with the install script to get updates.`
  }
}

/** Removes what an earlier update left behind. */
export function cleanUp(): void {
  if (unavailableReason()) return
  const root = installRoot()
  rmSync(previous(root), { recursive: true, force: true })
  if (!ready) rmSync(staging(root), { recursive: true, force: true })
}

async function latestVersion(): Promise<string> {
  const response = await fetch(LATEST, { headers: { Accept: "application/vnd.github+json", "User-Agent": "underleaf-updater" } })
  if (response.ok) {
    const body = (await response.json()) as { tag_name?: string }
    const version = versionOf(body.tag_name ?? "")
    if (version) return version
  }
  // The API is rate limited; the release page's redirect names the latest tag too.
  const redirect = await fetch("https://github.com/underleafapp/underleaf/releases/latest", { redirect: "manual", headers: { "User-Agent": "underleaf-updater" } })
  const location = redirect.headers.get("location") ?? ""
  const version = versionOf(location.split("/tag/")[1] ?? "")
  if (!version) throw new Error(`GitHub answered ${response.status}.`)
  return version
}

let ready: { version: string; unpacked: string } | null = null

/** Where updating stands, as Settings > About and the windows' Update button show it. */
export type UpdateStatus = {
  state: "idle" | "checking" | "downloading" | "ready" | "current" | "unavailable" | "error"
  /** The running version. */
  current: string
  /** The version being downloaded or waiting to be swapped in. */
  version?: string
  /** Why updates are unavailable, or what went wrong. */
  message?: string
  checkedAt?: number
}

export type UpdateResult = { kind: "current"; version: string } | { kind: "ready"; version: string } | { kind: "unavailable"; reason: string }

export async function checkForUpdate(onDownload?: (version: string) => void): Promise<UpdateResult> {
  const reason = unavailableReason()
  if (reason) return { kind: "unavailable", reason }
  const latest = await latestVersion()
  if (ready?.version === latest) return { kind: "ready", version: latest }
  const current = app.getVersion()
  if (compareVersions(latest, current) <= 0) return { kind: "current", version: current }
  onDownload?.(latest)
  ready = { version: latest, unpacked: await stage(latest) }
  return { kind: "ready", version: latest }
}

async function stage(version: string): Promise<string> {
  const root = installRoot()
  const folder = staging(root)
  const asset = desktopAsset()
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  try {
    const base = `${RELEASES}/v${version}`
    const sums = await fetch(`${base}/SHA256SUMS`)
    if (!sums.ok) throw new Error(`No checksums for ${version} (${sums.status}).`)
    const expected = (await sums.text())
      .split("\n")
      .map((line) => line.trim().split(/\s+/))
      .find(([, name]) => name === asset || name === `*${asset}`)?.[0]
      ?.toLowerCase()
    if (!expected) throw new Error(`The ${version} release has no ${asset}.`)
    const archive = path.join(folder, asset)
    const response = await fetch(`${base}/${asset}`)
    if (!response.ok || !response.body) throw new Error(`Could not download ${asset} (${response.status}).`)
    const hash = createHash("sha256")
    const body = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream)
    body.on("data", (chunk: Buffer) => hash.update(chunk))
    await pipeline(body, createWriteStream(archive))
    if (hash.digest("hex") !== expected) throw new Error(`${asset} does not match its checksum.`)
    const tar = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar"
    const unpack = spawnSync(tar, [process.platform === "win32" ? "-xf" : "-xzf", archive, "-C", folder])
    if (unpack.status !== 0) throw new Error(`Could not unpack ${asset}.`)
    rmSync(archive, { force: true })
    const unpacked = path.join(folder, path.basename(root))
    const exe = launcher()
    const binary = process.platform === "darwin" ? path.join(unpacked, "Contents", "MacOS", exe) : path.join(unpacked, exe)
    if (!existsSync(binary)) throw new Error(`${asset} does not hold ${path.relative(folder, binary)}.`)
    return unpacked
  } catch (error) {
    rmSync(folder, { recursive: true, force: true })
    throw error
  }
}

export function updateReady(): string | null {
  return ready?.version ?? null
}

/** Swaps the staged app in once this process has exited; `relaunch` starts it again. */
export function applyOnQuit(relaunch: boolean): void {
  if (!ready || !existsSync(ready.unpacked)) return
  const root = installRoot()
  const old = previous(root)
  const exe = process.platform === "darwin" ? root : path.join(root, launcher())
  if (process.platform === "win32") {
    const q = (p: string) => `'${p.replace(/'/g, "''")}'`
    const script = path.join(app.getPath("temp"), `underleaf-update-${process.pid}.ps1`)
    const lines = [
      "$ErrorActionPreference = 'Stop'",
      `Wait-Process -Id ${process.pid} -ErrorAction SilentlyContinue`,
      `$root = ${q(root)}; $old = ${q(old)}; $new = ${q(ready.unpacked)}`,
      "if (Test-Path $old) { Remove-Item $old -Recurse -Force }",
      "for ($try = 0; $try -lt 40; $try++) { try { Move-Item $root $old; break } catch { Start-Sleep -Milliseconds 250 } }",
      "if (Test-Path $root) { exit 1 }",
      "try { Move-Item $new $root } catch { Move-Item $old $root; exit 1 }",
      "Remove-Item $old -Recurse -Force -ErrorAction SilentlyContinue",
      `Remove-Item ${q(staging(root))} -Recurse -Force -ErrorAction SilentlyContinue`,
      ...(relaunch ? [`Start-Process ${q(exe)}`] : []),
      `Remove-Item ${q(script)} -Force -ErrorAction SilentlyContinue`,
    ]
    writeFileSync(script, lines.join("\r\n"))
    spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", script], { detached: true, stdio: "ignore", windowsHide: true }).unref()
  } else {
    const q = (p: string) => `'${p.replace(/'/g, `'\\''`)}'`
    const open = process.platform === "darwin" ? `open ${q(root)}` : `${q(exe)} >/dev/null 2>&1 &`
    const script = [
      `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.2; done`,
      `rm -rf ${q(old)}`,
      `mv ${q(root)} ${q(old)} || exit 1`,
      `if ! mv ${q(ready.unpacked)} ${q(root)}; then mv ${q(old)} ${q(root)}; exit 1; fi`,
      `rm -rf ${q(old)} ${q(staging(root))}`,
      ...(relaunch ? [open] : []),
    ].join("\n")
    spawn("/bin/sh", ["-c", script], { detached: true, stdio: "ignore" }).unref()
  }
  ready = null
}
