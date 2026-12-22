import { create } from "zustand"

import { desktopApp } from "@/lib/desktop-app"

export type SettingsSection = "general" | "documents" | "account" | "agents" | "help" | "about"

interface SettingsState {
  open: boolean
  section: SettingsSection
  openSettings: (section?: SettingsSection) => void
  close: () => void
}

/** Whether the Settings dialog is showing, and which section. Opening is idempotent, so a menu item and its key can both ask. */
export const useSettingsStore = create<SettingsState>((set) => ({
  open: false,
  section: "general",
  openSettings: (section) => {
    // In the desktop app Settings is a window of its own.
    const bridge = desktopApp()
    if (bridge?.openSettings) {
      void bridge.openSettings(section)
      return
    }
    set((state) => ({ open: true, section: section ?? (state.open ? state.section : "general") }))
  },
  close: () => set({ open: false }),
}))

/** Cmd+, (Ctrl+, elsewhere): the standard key for Settings. */
export function isSettingsShortcut(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">): boolean {
  return event.key === "," && (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey
}

/**
 * Installs the shortcut and the hook the desktop app's menu calls
 * (`window.underleafSettings.open()`). The key is taken in the capture phase,
 * so no editor binding sees it.
 */
export function installSettingsShortcut(): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (!isSettingsShortcut(event)) return
    event.preventDefault()
    event.stopPropagation()
    useSettingsStore.getState().openSettings()
  }
  const target = window as { underleafSettings?: { open(section?: SettingsSection): void } }
  target.underleafSettings = { open: (section) => useSettingsStore.getState().openSettings(section) }
  document.addEventListener("keydown", onKeyDown, true)
  return () => {
    document.removeEventListener("keydown", onKeyDown, true)
    delete target.underleafSettings
  }
}
