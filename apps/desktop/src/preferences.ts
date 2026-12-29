import path from "node:path"
import { app, BrowserWindow, nativeImage } from "electron"
import { readJsonObject, writeJsonObject } from "./json-file"

/*
 * The light icon is the app's own; the dark one (Settings > General) is drawn over it while the app
 * runs: the Dock icon on macOS, each window's icon on Windows and Linux. The choice is kept in
 * `app-prefs.json`.
 */
export type AppIcon = "light" | "dark"
const prefsFile = () => path.join(app.getPath("userData"), "app-prefs.json")
export function readPrefs(): { icon?: AppIcon; lastVersion?: string } {
  const prefs = readJsonObject(prefsFile())
  return {
    ...(prefs.icon === "dark" || prefs.icon === "light" ? { icon: prefs.icon } : {}),
    ...(typeof prefs.lastVersion === "string" ? { lastVersion: prefs.lastVersion } : {}),
  }
}
export function writePrefs(change: { icon?: AppIcon; lastVersion?: string }): void {
  // Kept for this run when it can't be written.
  writeJsonObject(prefsFile(), { ...readJsonObject(prefsFile()), ...change })
}

// Read only after the shell has selected its userData directory.
export function createIconController() {
  let appIcon: AppIcon = readPrefs().icon === "dark" ? "dark" : "light"
  const iconImage = () => nativeImage.createFromPath(path.join(app.getAppPath(), "build", appIcon === "dark" ? "icon-dark.png" : "icon.png"))

  function applyAppIcon(windows: BrowserWindow[] = BrowserWindow.getAllWindows()): void {
    const image = iconImage()
    if (image.isEmpty()) return
    if (process.platform === "darwin") {
      // The bundle's icon is the light one; only a change needs drawing.
      if (appIcon === "dark" || app.isReady()) app.dock?.setIcon(image)
    } else {
      for (const window of windows) if (!window.isDestroyed()) window.setIcon(image)
    }
  }

  function setAppIcon(icon: AppIcon): AppIcon {
    appIcon = icon === "dark" ? "dark" : "light"
    writePrefs({ icon: appIcon })
    applyAppIcon()
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send("underleaf:emit", "app-icon", appIcon)
    return appIcon
  }

  return { get icon() { return appIcon }, applyAppIcon, setAppIcon }
}
