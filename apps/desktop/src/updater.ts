/**
 * Updates from the latest GitHub release, every 6 hours (`UNDERLEAF_NO_AUTO_UPDATE=1` turns it off).
 * The release's `underleaf-desktop-<os>-<cpu>` archive is checked against SHA256SUMS and unpacked
 * beside the installed app; once the app has quit, a small script swaps it in (and relaunches it
 * when the person chose Restart). A running Chromium app loads its helpers from its own folder,
 * so the folder is never replaced while the app runs.
 */
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { createWriteStream, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { app } from "electron"

const LATEST = process.env.UNDERLEAF_LATEST_RELEASE_URL ?? "https://api.github.com/repos/underleafapp/underleaf/releases/latest"
const RELEASES = (process.env.UNDERLEAF_RELEASES_URL ?? "https://github.com/underleafapp/underleaf/releases/download").replace(/\/+$/, "")
export const FIRST_CHECK_MS = 30_000
/** How long the release server may take to answer, and a download may go without a byte. */
const ANSWER_MS = 30_000
const STALL_MS = 60_000
/** No release of the app is near this size: a server that says otherwise is not believed. */
export const MAX_DOWNLOAD_BYTES = 1024 * 1024 * 1024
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
  // SemVer: a pre-release is dot-separated identifiers, none empty (`v9.9.9-..` is not a version).
  return /^\d+\.\d+\.\d+(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/.test(version) ? version : null
}

/** The installed app: `Underleaf.app` on macOS, the folder that holds the executable elsewhere. */
function installRoot(): string {
  // Tests point the updater at a folder of their own (the app they run is not an installed one).
  if (process.env.UNDERLEAF_UPDATE_ROOT) return path.resolve(process.env.UNDERLEAF_UPDATE_ROOT)
  const exe = process.execPath
  return process.platform === "darwin" ? path.resolve(exe, "../../..") : path.dirname(exe)
}

/** What starts the app: on Linux the `underleaf-desktop` script beside the Electron binary (it adds `--no-sandbox`). */
const launcher = () => (process.platform === "linux" ? "underleaf-desktop" : path.basename(process.execPath))

const staging = (root: string) => path.join(path.dirname(root), ".underleaf-update")
const previous = (root: string) => path.join(path.dirname(root), `.${path.basename(root)}.old`)

export function unavailableReason(): string | null {
  if (!app.isPackaged && !process.env.UNDERLEAF_UPDATE_ROOT) return "Updates are only for the installed app."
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

/** What changed in a release, from its notes: the "- " lines (one per merged pull request). */
export function releaseNotes(body: string | undefined, version: string): string[] {
  return (body ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^[-*] /.test(line))
    // Direction overrides and invisible characters would turn or hide the text around them.
    .map((line) => line.slice(2).replace(/[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g, "").replace(/\s+by @\S+ in \S+$/, "").trim().slice(0, 300))
    .filter((line) => line && line !== `Underleaf ${version}`)
    .slice(0, 12)
}

/** Fetches with a time limit, and says plainly what went wrong instead of the network library's words. */
async function fetchWithin(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(ANSWER_MS) })
  } catch (error) {
    const name = error instanceof Error ? error.name : ""
    throw new Error(name === "TimeoutError" || name === "AbortError" ? "The update server did not answer. Underleaf will try again later." : "Underleaf could not reach the update server. Check the connection; it will try again later.")
  }
}

/** The SHA-256 GitHub records for each asset of a release (`assets[].digest`), a second source besides SHA256SUMS. */
type Digests = Record<string, string>

async function latestRelease(): Promise<{ version: string; notes: string[]; digests: Digests }> {
  const response = await fetchWithin(LATEST, { headers: { Accept: "application/vnd.github+json", "User-Agent": "underleaf-updater" } })
  if (response.ok) {
    let body: { tag_name?: string; body?: string; assets?: { name?: string; digest?: string }[] }
    try {
      body = (await response.json()) as typeof body
    } catch {
      throw new Error("The update server answered with something Underleaf can't read. It will try again later.")
    }
    const version = versionOf(body.tag_name ?? "")
    if (!version) throw new Error("The update server's answer names no version. It will try again later.")
    const digests: Digests = {}
    for (const asset of Array.isArray(body.assets) ? body.assets : []) {
      if (typeof asset?.name === "string" && typeof asset.digest === "string" && /^sha256:[0-9a-f]{64}$/i.test(asset.digest)) digests[asset.name] = asset.digest.slice(7).toLowerCase()
    }
    return { version, notes: releaseNotes(body.body, version), digests }
  }
  // Only GitHub's own API, and only when it is rate limited, falls back to the release page (whose redirect names
  // the latest tag). Any other failure, or a server set with UNDERLEAF_LATEST_RELEASE_URL, is an error: never "up to date".
  if (process.env.UNDERLEAF_LATEST_RELEASE_URL || (response.status !== 403 && response.status !== 429)) {
    throw new Error(`The update server answered ${response.status}. Underleaf will try again later.`)
  }
  const redirect = await fetchWithin("https://github.com/underleafapp/underleaf/releases/latest", { redirect: "manual", headers: { "User-Agent": "underleaf-updater" } })
  const location = redirect.headers.get("location") ?? ""
  const version = versionOf(location.split("/tag/")[1] ?? "")
  if (!version) throw new Error(`GitHub answered ${response.status}. Underleaf will try again later.`)
  return { version, notes: [], digests: {} }
}

let ready: { version: string; unpacked: string; notes: string[] } | null = null

/** Where updating stands, as Settings > About and the windows' Update button show it. */
export type UpdateStatus = {
  state: "idle" | "checking" | "downloading" | "verifying" | "ready" | "current" | "unavailable" | "error"
  /** Bytes of the download so far, and in all (0 when the server did not say). */
  progress?: { received: number; total: number }
  /** What the new version changes, one line each. */
  notes?: string[]
  /** Set after the app has just been updated, until a window has said so: the version it came from. */
  updatedFrom?: string
  /** The running version. */
  current: string
  /** The version being downloaded or waiting to be swapped in. */
  version?: string
  /** Why updates are unavailable, or what went wrong. */
  message?: string
  checkedAt?: number
}

export type UpdateResult = { kind: "current"; version: string } | { kind: "ready"; version: string; notes: string[] } | { kind: "unavailable"; reason: string }

export interface UpdateProgress {
  /** The download began (or moved on): bytes so far and in all. */
  download(version: string, notes: string[], received: number, total: number): void
  /** Downloaded: checking it against SHA256SUMS and unpacking it. */
  verify(version: string): void
}

export async function checkForUpdate(progress?: UpdateProgress): Promise<UpdateResult> {
  const reason = unavailableReason()
  if (reason) return { kind: "unavailable", reason }
  const { version: latest, notes, digests } = await latestRelease()
  if (ready?.version === latest) return { kind: "ready", version: latest, notes: ready.notes }
  const current = app.getVersion()
  if (compareVersions(latest, current) <= 0) return { kind: "current", version: current }
  progress?.download(latest, notes, 0, 0)
  const unpacked = await stage(latest, digests, (received, total) => progress?.download(latest, notes, received, total), () => progress?.verify(latest))
  ready = { version: latest, unpacked, notes }
  return { kind: "ready", version: latest, notes }
}

async function stage(version: string, digests: Digests, onBytes: (received: number, total: number) => void, onVerify: () => void): Promise<string> {
  const root = installRoot()
  const folder = staging(root)
  const asset = desktopAsset()
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  try {
    const base = `${RELEASES}/v${version}`
    const sums = await fetchWithin(`${base}/SHA256SUMS`)
    if (!sums.ok) throw new Error(`No checksums for ${version} (${sums.status}).`)
    const expected = (await sums.text())
      .split("\n")
      .map((line) => line.trim().split(/\s+/))
      .find(([, name]) => name === asset || name === `*${asset}`)?.[0]
      ?.toLowerCase()
    if (!expected) throw new Error(`The ${version} release has no ${asset}.`)
    // The checksum file and the download come from one server; GitHub's own record of the asset must agree too.
    const recorded = digests[asset]
    if (recorded && recorded !== expected) throw new Error(`The ${version} checksums don't match GitHub's record of ${asset}, so it was not installed.`)
    const archive = path.join(folder, asset)
    const stalled = new AbortController()
    const response = await fetch(`${base}/${asset}`, { signal: stalled.signal }).catch(() => {
      throw new Error(`Could not download ${asset}. Underleaf will try again later.`)
    })
    if (!response.ok || !response.body) throw new Error(`Could not download ${asset} (${response.status}).`)
    const hash = createHash("sha256")
    const total = Number(response.headers.get("content-length")) || 0
    if (total > MAX_DOWNLOAD_BYTES) throw new Error(`The ${version} download says it is ${Math.round(total / 1024 / 1024)} MB, far larger than any release; it was not downloaded.`)
    let received = 0
    let timer = setTimeout(() => stalled.abort(), STALL_MS)
    const body = Readable.fromWeb(response.body as import("node:stream/web").ReadableStream)
    body.on("data", (chunk: Buffer) => {
      clearTimeout(timer)
      timer = setTimeout(() => stalled.abort(), STALL_MS)
      hash.update(chunk)
      received += chunk.length
      if (received > MAX_DOWNLOAD_BYTES) body.destroy(new Error("too large"))
      onBytes(received, total)
    })
    try {
      await pipeline(body, createWriteStream(archive))
    } catch {
      throw new Error(received > MAX_DOWNLOAD_BYTES
        ? `The ${version} download grew past any release's size and was stopped.`
        : stalled.signal.aborted
          ? "The download stopped receiving data. Underleaf will try again later."
          : "The download was cut off. Underleaf will try again later.")
    } finally {
      clearTimeout(timer)
    }
    if (total > 0 && received !== total) throw new Error("The download was cut off. Underleaf will try again later.")
    onVerify()
    if (hash.digest("hex") !== expected) throw new Error(`${asset} does not match its checksum.`)
    const tar = process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar"
    // Unpacked in another process without blocking: the windows stay responsive meanwhile.
    const status = await new Promise<number | null>((resolve) => {
      const child = spawn(tar, [process.platform === "win32" ? "-xf" : "-xzf", archive, "-C", folder], { stdio: "ignore", windowsHide: true })
      child.on("error", () => resolve(-1))
      child.on("close", resolve)
    })
    if (status !== 0) throw new Error(`Could not unpack ${asset}.`)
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
