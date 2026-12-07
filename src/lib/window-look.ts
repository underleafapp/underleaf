import { create } from "zustand"
import { persist } from "zustand/middleware"

import { desktopApp } from "@/lib/desktop-app"
import { useThemeStore } from "@/lib/theme-store"

/**
 * The desktop window's material, chosen in the welcome flow (`welcome-flow.tsx`):
 * `translucent` lets the macOS window material show through the editor's desk,
 * `opaque` paints it solid. Only the macOS app has a material to choose; on
 * other platforms the choice is stored but changes nothing.
 */
export type WindowMaterial = "translucent" | "opaque"

interface WindowLookState {
  material: WindowMaterial
  setMaterial: (material: WindowMaterial) => void
}

export const useWindowLook = create<WindowLookState>()(
  persist(
    (set) => ({ material: "translucent", setMaterial: (material) => set({ material }) }),
    {
      name: "underleaf-window-material",
      partialize: ({ material }) => ({ material }),
      merge: (persisted, current) => {
        const material = (persisted as { material?: unknown } | undefined)?.material
        return { ...current, material: material === "opaque" ? "opaque" : "translucent" }
      },
    },
  ),
)

/** Whether this window has a material to choose: the macOS desktop app. */
export function hasWindowMaterial(): boolean {
  const app = desktopApp()
  return Boolean(app?.titlebar && typeof app.setWindowLook === "function")
}

/** Applies the stored material and theme to the window and the page. */
export function syncWindowLook(): void {
  if (!hasWindowMaterial()) return
  const { material } = useWindowLook.getState()
  document.documentElement.classList.toggle("window-translucent", material === "translucent")
  void desktopApp()?.setWindowLook?.(material, useThemeStore.getState().theme)
}

/** Keeps the window's look following the two settings for the page's lifetime. */
export function installWindowLook(): void {
  if (!hasWindowMaterial()) return
  syncWindowLook()
  useWindowLook.subscribe(syncWindowLook)
  useThemeStore.subscribe((state, previous) => { if (state.theme !== previous.theme) syncWindowLook() })
}
