import { useEffect } from "react"
import { toast } from "sonner"

import { desktopApp } from "@/lib/desktop-app"

import { useAppUpdate } from "./app-update-status"
import { RELEASES_PAGE } from "./use-app-update"

/** After the app has updated itself, its first window says so once, with a link to what changed. */
export function UpdatedNote() {
  const status = useAppUpdate()
  const from = status?.updatedFrom
  const current = status?.current
  useEffect(() => {
    if (!from || !current || desktopApp()?.print) return
    void desktopApp()?.updates?.seen?.()
    toast(`Underleaf is now ${current}`, {
      description: `Updated from ${from}.`,
      action: { label: "What’s New", onClick: () => window.open(`${RELEASES_PAGE}/tag/v${current}`, "_blank") },
      duration: 8000,
    })
  }, [from, current])
  return null
}
