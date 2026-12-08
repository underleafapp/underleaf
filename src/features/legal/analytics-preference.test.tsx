import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

vi.mock("posthog-js", () => ({
  default: { opt_out_capturing: vi.fn(), opt_in_capturing: vi.fn() },
}))

import { AnalyticsPreference } from "./analytics-preference"

describe("AnalyticsPreference", () => {
  beforeEach(() => {
    localStorage.clear()
    delete window.__UNDERLEAF_LOCAL__
  })

  afterEach(() => {
    delete window.__UNDERLEAF_LOCAL__
  })

  it("renders a working opt-out switch on the website", () => {
    render(<AnalyticsPreference />)

    const toggle = screen.getByRole("switch")
    expect(toggle).toHaveAttribute("aria-checked", "true")

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute("aria-checked", "false")
    expect(localStorage.getItem("underleaf:analytics-opt-out")).toBe("true")

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute("aria-checked", "true")
    expect(localStorage.getItem("underleaf:analytics-opt-out")).toBeNull()
  })

  it("points desktop app users to Settings -> General", () => {
    window.__UNDERLEAF_LOCAL__ = { apiVersion: 1 }
    render(<AnalyticsPreference />)

    expect(screen.queryByRole("switch")).not.toBeInTheDocument()
    expect(screen.getByText(/Settings → General → Usage analytics/)).toBeInTheDocument()
  })
})
