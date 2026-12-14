import { desktopApp } from "@/lib/desktop-app"

/**
 * The hidden window the app prints a PDF from (apps/desktop/src/print.ts)
 * shows the same editor in print mode: read-only, at full size, sheets
 * touching with no desk between them and no controls, so that Chromium,
 * printing at the paper's size with no margins, puts each sheet on one page.
 */
export const PRINT_MODE = typeof window !== "undefined" && desktopApp()?.print === true
