import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { FeatureLoading } from "./feature-boundary"

describe("feature boundary surfaces", () => {
  it("exposes an announced loading state without changing its layout slot", () => {
    render(<FeatureLoading className="min-h-12" label="Loading preview…" />)

    const loading = screen.getByRole("status", { name: "Loading preview…" })
    expect(loading).toHaveClass("min-h-12")
    expect(loading).toHaveAttribute("aria-live", "polite")
  })

})
