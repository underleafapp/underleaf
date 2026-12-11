import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { FeatureError, FeatureLoading, prefetchFeature } from "./feature-boundary"

describe("feature boundary surfaces", () => {
  it("exposes an announced loading state without changing its layout slot", () => {
    render(<FeatureLoading className="min-h-12" label="Loading preview…" />)

    const loading = screen.getByRole("status", { name: "Loading preview…" })
    expect(loading).toHaveClass("min-h-12")
    expect(loading).toHaveAttribute("aria-live", "polite")
  })

  it("exposes an assertive error surface", () => {
    render(<FeatureError label="Preview failed" />)

    expect(screen.getByRole("alert")).toHaveTextContent("Preview failed")
    expect(screen.getByRole("alert")).toHaveAttribute("aria-live", "assertive")
  })

  it("starts a feature prefetch without surfacing chunk failures", () => {
    const loader = vi.fn().mockRejectedValue(new Error("chunk unavailable"))

    prefetchFeature(loader)

    expect(loader).toHaveBeenCalledOnce()
  })
})
