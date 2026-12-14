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

export const RELEASES_PAGE = "https://github.com/underleafapp/underleaf/releases"

/** "12.3 MB", as Finder writes sizes (decimal megabytes). */
export function formatBytes(bytes: number): string {
  if (bytes < 1_000_000) return `${Math.max(0, Math.round(bytes / 1000))} KB`
  return `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`
}

/** How far the download is, 0 to 1, or null when the size is not known. */
export function downloadFraction(status: AppUpdateStatus): number | null {
  if (status.state === "verifying") return 1
  const progress = status.progress
  if (status.state !== "downloading" || !progress?.total) return null
  return Math.min(1, progress.received / progress.total)
}

export const isUpdateBusy = (status: AppUpdateStatus | null) => status?.state === "downloading" || status?.state === "verifying"

/** One line on where updating stands, for Settings > About and the corner button's tooltip. */
export function updateLine(status: AppUpdateStatus): string {
  switch (status.state) {
    case "checking": return "Checking for updates…"
    case "downloading": {
      const fraction = downloadFraction(status)
      const of = status.progress?.total ? `${formatBytes(status.progress.received)} of ${formatBytes(status.progress.total)}` : status.progress?.received ? formatBytes(status.progress.received) : ""
      return [`Downloading Underleaf ${status.version ?? ""}`.trim(), of, fraction !== null ? `${Math.floor(fraction * 100)}%` : ""].filter(Boolean).join(" · ")
    }
    case "verifying": return `Getting Underleaf ${status.version ?? ""} ready…`.replace("  ", " ")
    case "ready": return `Underleaf ${status.version} is ready. Restart to use it, or it starts with Underleaf next time.`
    case "current": return `Underleaf ${status.current} is the newest version.`
    case "unavailable": return status.message ?? "Updates are not available for this copy."
    case "error": return `Could not update. ${status.message ?? ""}`.trim()
    default: return "Underleaf looks for updates by itself and downloads them in the background."
  }
}
