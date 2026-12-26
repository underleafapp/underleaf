import { toast } from "sonner"
import { FilesIcon, FileTextIcon, GearSixIcon, LinkIcon } from "@underleaf/document-export/product-icons"

import { useSettingsStore } from "@/features/settings/settings-store"
import { desktopApp } from "@/lib/desktop-app"
import { errorText } from "@/lib/error-text"
import type { Command } from "./command-menu-context"

/** What the palette offers about the app itself, around whatever document is open. None on the website. */
export function appCommands(): Command[] {
  const app = desktopApp()
  if (!app?.openEditor || !app.library) return []
  const fail = (error: unknown) => { toast.error(errorText(error)) }
  return [
    { id: "app.new", label: "New Document", keywords: ["create", "blank"], icon: FileTextIcon, onSelect: () => { void app.library!.create("Untitled").then(({ url }) => app.openEditor!(new URL(url, window.location.origin).href)).catch(fail) } },
    ...(app.showHome ? [{ id: "app.home", label: "All Documents", description: "The home screen", keywords: ["open", "home", "library", "trash", "templates", "import"], icon: FilesIcon, onSelect: () => { void app.showHome!().catch(fail) } }] : []),
    ...(app.share ? [{ id: "app.shared", label: "Shared Links", description: "Everything you have shared", keywords: ["shared", "share", "links"], icon: LinkIcon, onSelect: () => useSettingsStore.getState().openSettings("account") }] : []),
    { id: "app.settings", label: "Settings", keywords: ["preferences", "options", "account"], icon: GearSixIcon, onSelect: () => useSettingsStore.getState().openSettings() },
  ]
}
