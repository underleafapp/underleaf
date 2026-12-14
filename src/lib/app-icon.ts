import { useEffect, useState } from "react"

import { desktopApp } from "@/lib/desktop-app"

export type AppIcon = "light" | "dark"

/** The app icon the person picked in Settings > General (the desktop app; "light" elsewhere). */
export function useAppIcon(): [AppIcon, ((icon: AppIcon) => void) | null] {
  const [icon, setIcon] = useState<AppIcon>("light")
  useEffect(() => {
    const appIcon = desktopApp()?.appIcon
    if (!appIcon) return
    let live = true
    appIcon.get().then((value) => { if (live) setIcon(value) }, () => undefined)
    const stop = appIcon.onChange((value) => setIcon(value))
    return () => { live = false; stop() }
  }, [])
  const appIcon = desktopApp()?.appIcon
  const change = appIcon ? (next: AppIcon) => { setIcon(next); void appIcon.set(next) } : null
  return [icon, change]
}

/** A 512 px raster of the icon: an SVG with filters is drawn at 1x and looks soft on a Retina display. */
export const appIconImage = (icon: AppIcon) => (icon === "dark" ? "/underleaf-app-icon-dark-512.png" : "/underleaf-app-icon-512.png")
