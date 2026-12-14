import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { TooltipProvider } from "@/components/ui/plate/tooltip"
import type { AppUpdateStatus } from "@/lib/desktop-app"

let status: AppUpdateStatus | null = null
vi.mock("./app-update-status", () => ({ useAppUpdate: () => status }))

const { UpdateButton } = await import("./update-button")

const show = (next: AppUpdateStatus | null) => {
  status = next
  return render(<TooltipProvider><UpdateButton /></TooltipProvider>)
}

describe("UpdateButton", () => {
  it("shows nothing while the app is current", () => {
    const { container } = show({ state: "current", current: "1.0.0" } as AppUpdateStatus)
    expect(container.textContent).toBe("")
  })

  it("shows how far a download has come beside its ring", () => {
    show({ state: "downloading", current: "1.0.0", version: "1.1.0", progress: { received: 34_000_000, total: 100_000_000 } } as AppUpdateStatus)
    expect(screen.getByText("34%")).toBeTruthy()
    expect(screen.getByRole("status").getAttribute("aria-label")).toBe("Downloading Underleaf 1.1.0 · 34 MB of 100 MB · 34%")
  })

  it("says it is preparing while the download is checked", () => {
    show({ state: "verifying", current: "1.0.0", version: "1.1.0" } as AppUpdateStatus)
    expect(screen.getByText("Preparing…")).toBeTruthy()
  })

  it("offers Restart to Update once the new version is ready", () => {
    show({ state: "ready", current: "1.0.0", version: "1.1.0" } as AppUpdateStatus)
    expect(screen.getByRole("button", { name: "Restart to Update" })).toBeTruthy()
  })
})
