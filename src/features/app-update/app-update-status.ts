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
