import { useEffect, useState } from "react"

import { desktopApp, type AppUpdateStatus } from "@/lib/desktop-app"

/** Where the app's updates stand, kept current by the app (null outside the desktop app). */
export function useAppUpdate(): AppUpdateStatus | null {
  const [status, setStatus] = useState<AppUpdateStatus | null>(null)
  useEffect(() => {
    const updates = desktopApp()?.updates
    if (!updates) return
    let live = true
    updates.status().then((value) => { if (live) setStatus(value) }, () => undefined)
    const stop = updates.onStatus((value) => setStatus(value))
    return () => { live = false; stop() }
  }, [])
  return status
}

export function checkForUpdates(): void {
  void desktopApp()?.updates?.check()
}

export function restartToUpdate(): void {
  void desktopApp()?.restartToUpdate?.()
}

/** One line on where updating stands, for Settings > About. */
export function updateLine(status: AppUpdateStatus): string {
  switch (status.state) {
    case "checking": return "Checking for updates…"
    case "downloading": return status.version ? `Downloading ${status.version}…` : "Downloading…"
    case "ready": return `Version ${status.version} is ready. It is used from the next start.`
    case "current": return "Underleaf is up to date."
    case "unavailable": return status.message ?? "Updates are not available for this copy."
    case "error": return `Could not check for updates. ${status.message ?? ""}`.trim()
    default: return "Underleaf looks for updates by itself and downloads them quietly."
  }
}
