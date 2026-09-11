import { describe, expect, it } from "vitest"

import { landingFeatureCardVariants } from "./landing-card"

describe("landing card recipe", () => {
  it("keeps the compact landing feature surface stable", () => {
    expect(landingFeatureCardVariants()).toBe(
      "rounded-2xl bg-muted/40 p-6 space-y-3 transition-colors hover:bg-muted/60"
    )
  })

  it("adds spacious responsive padding without changing the shared surface", () => {
    expect(landingFeatureCardVariants({ size: "spacious" })).toBe(
      "rounded-2xl bg-muted/40 p-6 md:p-8 space-y-3 transition-colors hover:bg-muted/60"
    )
  })
})
