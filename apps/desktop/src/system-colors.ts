/**
 * The person's own colors, read from the system and kept up to date: the accent (macOS, Windows, and
 * Linux through the desktop portal or GNOME's setting) and the text selection highlight (macOS and
 * Windows). Pages get them at start (`--underleaf-accent`, `--underleaf-highlight`) and then as
 * `system-colors` events whenever the person changes them; the page sets `--os-accent` and `--os-highlight`.
 */
import { execFile, spawn, type ChildProcess } from "node:child_process"
import { nativeTheme, systemPreferences } from "electron"

export interface SystemColors {
  /** RRGGBB, or null when the system has none. */
  accent: string | null
  /** RRGGBB, or null when the system has none. */
  highlight: string | null
}

const mac = process.platform === "darwin"
const windows = process.platform === "win32"
const linux = process.platform === "linux"

/** "#RRGGBB", "RRGGBBAA" and the like as RRGGBB, or null. */
export function hex6(value: string | null | undefined): string | null {
  const bare = (value ?? "").trim().replace(/^#/, "")
  return /^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(bare) ? bare.slice(0, 6).toLowerCase() : null
}

/** GNOME 47's accent names (`org.gnome.desktop.interface accent-color`) and the colors it draws them with. */
export const GNOME_ACCENTS: Record<string, string> = {
  blue: "3584e4",
  teal: "2190a4",
  green: "3a944a",
  yellow: "c88800",
  orange: "ed5b00",
  red: "e62d42",
  pink: "d56199",
  purple: "9141ac",
  slate: "6f8396",
}

/**
 * The portal's answer to `Settings.ReadOne("org.freedesktop.appearance", "accent-color")`, as gdbus
 * prints it: `(<(0.21, 0.52, 0.89)>,)`. Values outside 0..1 mean "no accent".
 */
export function parsePortalAccent(output: string): string | null {
  const match = output.match(/\(\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*\)/i)
  if (!match) return null
  const parts = match.slice(1, 4).map(Number)
  if (parts.some((v) => !Number.isFinite(v) || v < 0 || v > 1)) return null
  return parts.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("")
}

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 3000 }, (error, stdout) => resolve(error ? "" : String(stdout)))
  })
}

async function linuxAccent(): Promise<string | null> {
  if (process.env.UNDERLEAF_LINUX_ACCENT) return hex6(process.env.UNDERLEAF_LINUX_ACCENT)
  const portal = await run("gdbus", [
    "call", "--session", "--dest", "org.freedesktop.portal.Desktop", "--object-path", "/org/freedesktop/portal/desktop",
    "--method", "org.freedesktop.portal.Settings.ReadOne", "org.freedesktop.appearance", "accent-color",
  ])
  const fromPortal = parsePortalAccent(portal)
  if (fromPortal) return fromPortal
  const named = (await run("gsettings", ["get", "org.gnome.desktop.interface", "accent-color"])).trim().replace(/'/g, "")
  return GNOME_ACCENTS[named] ?? null
}

function safe(read: () => string): string | null {
  try {
    return hex6(read())
  } catch {
    return null
  }
}

/** What the system says now. Linux's answer comes later (`read`); this has what is known at once. */
let current: SystemColors = {
  accent: mac || windows ? safe(() => systemPreferences.getAccentColor()) : null,
  highlight: mac ? safe(() => systemPreferences.getColor("selected-text-background")) : windows ? safe(() => systemPreferences.getColor("highlight")) : null,
}

export function systemColors(): SystemColors {
  return current
}

async function read(): Promise<SystemColors> {
  if (linux) return { accent: await linuxAccent(), highlight: null }
  return {
    accent: safe(() => systemPreferences.getAccentColor()),
    highlight: mac ? safe(() => systemPreferences.getColor("selected-text-background")) : windows ? safe(() => systemPreferences.getColor("highlight")) : null,
  }
}

let monitor: ChildProcess | null = null

/** Reads the colors now and calls `changed` whenever the person changes them. */
export function watchSystemColors(changed: (colors: SystemColors) => void): void {
  let pending: ReturnType<typeof setTimeout> | null = null
  const refresh = () => {
    if (pending) clearTimeout(pending)
    // Settings often send a burst of notifications for one change.
    pending = setTimeout(() => {
      pending = null
      void read().then((colors) => {
        if (colors.accent === current.accent && colors.highlight === current.highlight) return
        current = colors
        changed(colors)
      })
    }, 120)
  }
  refresh()
  // The selection color has a light and a dark version.
  nativeTheme.on("updated", refresh)
  if (mac) {
    systemPreferences.subscribeNotification("AppleColorPreferencesChangedNotification", refresh)
    systemPreferences.subscribeNotification("AppleAquaColorVariantChanged", refresh)
  } else if (windows) {
    systemPreferences.on("accent-color-changed", refresh)
    systemPreferences.on("color-changed", refresh)
  } else if (linux && !process.env.UNDERLEAF_LINUX_ACCENT) {
    // The portal announces every appearance change (accent, color scheme, contrast) as SettingChanged.
    try {
      monitor = spawn("gdbus", ["monitor", "--session", "--dest", "org.freedesktop.portal.Desktop", "--object-path", "/org/freedesktop/portal/desktop"], { stdio: ["ignore", "pipe", "ignore"] })
      monitor.on("error", () => { monitor = null })
      monitor.stdout?.on("data", (chunk: Buffer) => { if (/SettingChanged.*(appearance|interface)/.test(chunk.toString())) refresh() })
    } catch {
      monitor = null
    }
  }
}

export function stopWatchingSystemColors(): void {
  monitor?.kill()
  monitor = null
}
