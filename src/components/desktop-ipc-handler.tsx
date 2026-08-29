import { useEffect } from "react"
import { useNavigate } from "@tanstack/react-router"
import { isDesktop } from "@/lib/desktop-env"
import { on, invoke } from "@/lib/desktop-bridge"
import { toast } from "sonner"
import type { MenuAction } from "@/lib/desktop-menu-actions"

export function DesktopIpcHandler() {
  const navigate = useNavigate()

  useEffect(() => {
    if (!isDesktop()) return

    const unsubOpenFile = on("open-file-request", (payload: unknown) => {
      if (typeof payload === "string" && payload.trim()) {
        navigate({ to: "/new", search: { draft: payload } })
      }
    })

    const unsubMenu = on("menu-action", async (action: unknown) => {
      if (typeof action !== "string") return
      const act = action as MenuAction

      switch (act) {
        case "new-draft": {
          navigate({ to: "/new", search: { isNew: true } })
          break
        }
        case "open-file": {
          try {
            const picked = await invoke<string | null>("open_file_dialog")
            if (picked) {
              navigate({ to: "/new", search: { draft: picked } })
            }
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to open file")
          }
          break
        }
        case "theme-light": {
          document.documentElement.classList.remove("dark")
          try {
            localStorage.setItem("theme", "light")
          } catch {}
          break
        }
        case "theme-dark": {
          document.documentElement.classList.add("dark")
          try {
            localStorage.setItem("theme", "dark")
          } catch {}
          break
        }
        case "theme-system": {
          const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches
          document.documentElement.classList.toggle("dark", systemDark)
          try {
            localStorage.setItem("theme", "system")
          } catch {}
          break
        }
        default: {
          window.dispatchEvent(new CustomEvent("underleaf:menu-action", { detail: act }))
          break
        }
      }
    })

    return () => {
      unsubOpenFile()
      unsubMenu()
    }
  }, [navigate])

  return null
}
