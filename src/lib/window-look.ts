import { desktopApp } from "@/lib/desktop-app"
import { useThemeStore } from "@/lib/theme-store"

/** Tells the app the chosen theme, so its window background and menus follow it. */
function syncWindowTheme(): void {
  void desktopApp()?.setWindowTheme?.(useThemeStore.getState().theme)
}

/** Keeps the window's theme following the setting for the page's lifetime. */
export function installWindowLook(): void {
  if (!desktopApp()?.setWindowTheme) return
  syncWindowTheme()
  useThemeStore.subscribe((state, previous) => { if (state.theme !== previous.theme) syncWindowTheme() })
}
