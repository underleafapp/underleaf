import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SettingsWindow } from "./settings-dialog"

vi.mock("@/lib/analytics", () => ({
  setAnalyticsCapturing: vi.fn(),
}))

import { setAnalyticsCapturing } from "@/lib/analytics"

describe("SettingsWindow analytics toggle", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    delete window.__UNDERLEAF_LOCAL__
    delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__
  })

  afterEach(() => {
    delete window.__UNDERLEAF_LOCAL__
    delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__
  })

  it("renders the usage analytics switch from the desktop bridge and toggles it", async () => {
    const status = vi.fn().mockResolvedValue({
      enabled: true,
      locked: false,
      telemetry: { installId: "id-1", version: "0.4.5" },
    })
    const setEnabled = vi.fn().mockResolvedValue({
      enabled: false,
      locked: false,
    })
    ;(window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = {
      version: 3,
      telemetry: { status, setEnabled },
    }
    window.__UNDERLEAF_LOCAL__ = {
      apiVersion: 1,
      telemetry: { installId: "id-1", version: "0.4.5" },
    }

    render(<SettingsWindow section="general" onSection={vi.fn()} />)

    const toggle = await screen.findByRole("switch")
    expect(toggle).toHaveAttribute("aria-checked", "true")
    expect(toggle).not.toBeDisabled()

    fireEvent.click(toggle)

    await waitFor(() => {
      expect(setEnabled).toHaveBeenCalledWith(false)
      expect(setAnalyticsCapturing).toHaveBeenCalledWith(false)
    })
    expect(toggle).toHaveAttribute("aria-checked", "false")
  })

  it("disables the usage analytics switch when locked by the environment", async () => {
    ;(window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = {
      version: 3,
      telemetry: {
        status: vi.fn().mockResolvedValue({ enabled: false, locked: true }),
        setEnabled: vi.fn(),
      },
    }

    render(<SettingsWindow section="general" onSection={vi.fn()} />)

    const toggle = await screen.findByRole("switch")
    expect(toggle).toHaveAttribute("aria-checked", "false")
    expect(toggle).toBeDisabled()
    expect(screen.getByText(/DO_NOT_TRACK, UNDERLEAF_TELEMETRY or CI/)).toBeInTheDocument()
  })
})
