import os from "node:os"
import path from "node:path"
import { app, BrowserWindow, nativeTheme, screen, type BrowserWindowConstructorOptions } from "electron"
import { systemColors } from "./system-colors"
import { onScreen, readJsonObject, rectangle, writeJsonObject } from "./json-file"

const mac = process.platform === "darwin"
/**
 * Windows draws its own caption buttons over the page's header (Window Controls Overlay), so the
 * header is the title bar, as in the system's own apps, and hovering Maximize shows Snap Layouts.
 * `UNDERLEAF_TITLEBAR_OVERLAY=1` turns it on elsewhere (Linux), to look at the layout in tests.
 */
export const overlayTitleBar = process.platform === "win32" || process.env.UNDERLEAF_TITLEBAR_OVERLAY === "1"
/** The header's height, which the caption buttons match. */
export const TITLEBAR_HEIGHT = 52
/** The Open and Settings windows' top strip, above their search field and tabs. */
export const SMALL_TITLEBAR_HEIGHT = 40

/**
 * The platform's window material behind sidebars: macOS vibrancy, Windows 11 (22H2 and later) Mica.
 * Linux has no common one, so its windows stay solid.
 */
const material: "vibrancy" | "mica" | null =
  mac ? "vibrancy" : process.platform === "win32" && Number(os.release().split(".")[2] ?? 0) >= 22621 ? "mica" : null

export function background(): string {
  if (material) return "#00000000"
  return nativeTheme.shouldUseDarkColors ? "#151515" : "#f6f6f6"
}

/*
 * macOS: the under-window background material (NSVisualEffectMaterialUnderWindowBackground, blended
 * behind the window). It is one of the window-background materials that macOS tints from the desktop
 * picture around the window ("Allow wallpaper tinting in windows"), whatever other windows sit behind
 * it, as Finder and Notes are. The sidebar material instead blurs whatever is directly behind
 * the window, so over another window it turns flat gray. "followWindow" dims it in an inactive window,
 * as AppKit does.
 */
const materialOptions: BrowserWindowConstructorOptions =
  material === "vibrancy" ? { vibrancy: "under-window", visualEffectState: "followWindow" }
  : material === "mica" ? { backgroundMaterial: "mica" }
  : {}

/** The caption buttons' glyph color for the light or dark theme; their background is the window's own. */
function titleBarOverlay(height = TITLEBAR_HEIGHT): Electron.TitleBarOverlayOptions {
  const dark = nativeTheme.shouldUseDarkColors
  return { color: material ? "#00000000" : background(), symbolColor: dark ? "#ffffff" : "#1a1a1a", height }
}

/** The caption buttons' height in each window: the editor's header, or the shorter top strip of the Open and Settings windows. */
const overlayHeights = new WeakMap<BrowserWindow, number>()

function frameOptions(overlayHeight: number): BrowserWindowConstructorOptions {
  if (mac) return { titleBarStyle: "hidden", trafficLightPosition: { x: 18, y: 18 } }
  if (overlayTitleBar) return { titleBarStyle: "hidden", titleBarOverlay: titleBarOverlay(overlayHeight) }
  return { autoHideMenuBar: false }
}

/** Follows the theme: the window's background and, on Windows, the caption buttons' glyphs. */
export function restyleWindows(): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.setBackgroundColor(background())
    if (overlayTitleBar) {
      try {
        window.setTitleBarOverlay(titleBarOverlay(overlayHeights.get(window)))
      } catch {
        // a window without the overlay
      }
    }
  }
}

/** Sizes and places editor windows had, so each document reopens where it was. */
export function loadWindowBounds() {
  const boundsFile = () => path.join(app.getPath("userData"), "window-bounds.json")
  const savedBounds: Record<string, Electron.Rectangle> = {}
  for (const [key, value] of Object.entries(readJsonObject(boundsFile()))) {
    const bounds = rectangle(value)
    if (bounds) savedBounds[key] = bounds
  }
  function rememberBounds(key: string, window: BrowserWindow): void {
    if (window.isDestroyed() || window.isFullScreen() || window.isMaximized()) return
    savedBounds[key] = window.getBounds()
    writeJsonObject(boundsFile(), savedBounds)
  }

  /** Saved bounds that still land on a screen; a window whose screen is gone opens centred instead. */
  function visibleBounds(key: string): Electron.Rectangle | undefined {
    const bounds = savedBounds[key]
    if (!bounds) return undefined
    return onScreen(bounds, screen.getAllDisplays().map((display) => display.workArea)) ? bounds : undefined
  }
  return { rememberBounds, visibleBounds }
}

export function createWindow(options: BrowserWindowConstructorOptions, overlayHeight = TITLEBAR_HEIGHT): BrowserWindow {
  const window = new BrowserWindow({
    title: "Underleaf",
    show: false,
    backgroundColor: background(),
    ...materialOptions,
    ...frameOptions(overlayHeight),
    webPreferences: {
      preload: path.join(app.getAppPath(), "build", "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      spellcheck: true,
      backgroundThrottling: false,
      additionalArguments: [
        `--underleaf-material=${material ?? "none"}`,
        `--underleaf-accent=${systemColors().accent ?? ""}`,
        `--underleaf-highlight=${systemColors().highlight ?? ""}`,
        `--underleaf-titlebar=${mac ? "mac" : overlayTitleBar ? "overlay" : "none"}`,
      ],
    },
    ...options,
  })
  overlayHeights.set(window, overlayHeight)
  return window
}
