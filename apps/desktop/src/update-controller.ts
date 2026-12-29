import { app, BrowserWindow } from "electron"
import type { MenuState } from "./menu"
import { readPrefs, writePrefs } from "./preferences"
import * as updater from "./updater"

export function createUpdateController(menuState: MenuState, rebuildMenu: () => void) {
  /*
   * Updates are quiet: the app looks every 6 hours and downloads a new version by itself. While one
   * waits, the windows show a small Update button (the page's `UpdateButton`) and the app menu offers
   * Restart to Update; Settings > About shows where things stand. No notifications, no alerts.
   */
  let updateStatus: updater.UpdateStatus = { state: "idle", current: app.getVersion() }
  let lastProgressSent = 0

  function setUpdateStatus(next: Partial<updater.UpdateStatus>): void {
    const before = updateStatus.state
    updateStatus = { ...updateStatus, ...next, current: app.getVersion() }
    const busy = updateStatus.state === "checking" || updateStatus.state === "downloading" || updateStatus.state === "verifying"
    // The Dock icon (macOS) and taskbar button (Windows, some Linux docks) show the download as the system shows one.
    const fraction = updateStatus.state === "downloading" && updateStatus.progress?.total ? updateStatus.progress.received / updateStatus.progress.total : updateStatus.state === "verifying" ? 2 : -1
    for (const window of BrowserWindow.getAllWindows()) if (!window.isDestroyed()) window.setProgressBar(fraction > 1 ? 2 : fraction, { mode: fraction > 1 ? "indeterminate" : "normal" })
    if (updateStatus.state !== before || !busy) {
      menuState.checking = busy
      menuState.updateLabel = updateStatus.state === "downloading" || updateStatus.state === "verifying" ? "Downloading Update…" : undefined
      menuState.updateReady = updateStatus.state === "ready" ? updateStatus.version ?? null : updater.updateReady()
      rebuildMenu()
    }
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send("underleaf:emit", "update-status", updateStatus)
    }
  }

  async function checkForUpdates(): Promise<updater.UpdateStatus> {
    if (menuState.checking) return updateStatus
    if (updater.updateReady()) return updateStatus
    setUpdateStatus({ state: "checking", message: undefined, progress: undefined })
    try {
      const result = await updater.checkForUpdate({
        download(version, notes, received, total) {
          // At most ten updates a second reach the windows.
          const now = Date.now()
          if (received !== 0 && received !== total && now - lastProgressSent < 100) return
          lastProgressSent = now
          setUpdateStatus({ state: "downloading", version, notes, progress: { received, total } })
        },
        verify(version) {
          setUpdateStatus({ state: "verifying", version })
        },
      })
      if (result.kind === "ready") setUpdateStatus({ state: "ready", version: result.version, notes: result.notes, progress: undefined, checkedAt: Date.now() })
      else if (result.kind === "current") setUpdateStatus({ state: "current", version: undefined, notes: undefined, progress: undefined, checkedAt: Date.now() })
      else setUpdateStatus({ state: "unavailable", version: undefined, message: result.reason })
    } catch (error) {
      setUpdateStatus({ state: "error", version: undefined, progress: undefined, message: error instanceof Error ? error.message : String(error) })
    }
    return updateStatus
  }

  /** After an update, the first window says so once; the version that ran last is kept in app-prefs.json. */
  function noteVersionChange(): void {
    const prefs = readPrefs()
    const current = app.getVersion()
    if (prefs.lastVersion && updater.compareVersions(current, prefs.lastVersion) > 0) updateStatus = { ...updateStatus, updatedFrom: prefs.lastVersion }
    if (prefs.lastVersion !== current) writePrefs({ lastVersion: current })
  }

  return {
    checkForUpdates, noteVersionChange,
    get status() { return updateStatus },
    markSeen() { updateStatus = { ...updateStatus, updatedFrom: undefined } },
  }
}
