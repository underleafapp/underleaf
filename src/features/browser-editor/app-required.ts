import { toast } from "sonner"

import { isBrowserEditor } from "@/lib/product-mode"
import { INSTALL_PAGE_HREF } from "@/lib/install-commands"
import { trackEvent } from "@/lib/analytics"

/** Thrown when a feature runs only in the app; the person has already been told. */
export class AppRequiredError extends Error {
  constructor(feature: string) {
    super(`${feature} needs the Underleaf app`)
    this.name = "AppRequiredError"
  }
}

export function isAppRequiredError(error: unknown): error is AppRequiredError {
  return error instanceof AppRequiredError
}

/**
 * In the browser editor, say that AI works in the app, offer the download and
 * throw. In the app this does nothing.
 */
export function requireApp(feature: string): void {
  if (!isBrowserEditor()) return
  toast("AI works in the Underleaf app", {
    id: "app-required",
    description: "Download Underleaf to write with Claude Code or Codex on your computer.",
    action: {
      label: "Download",
      onClick: () => {
        trackEvent("browser_download_clicked", { from: feature })
        window.location.assign(INSTALL_PAGE_HREF)
      },
    },
  })
  throw new AppRequiredError(feature)
}
