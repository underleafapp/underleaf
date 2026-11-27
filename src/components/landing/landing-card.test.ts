import { describe, expect, it } from "vitest"

import { landingFeatureCardVariants, landingPaperCard } from "./landing-card"

describe("landing card recipe", () => {
  it("keeps the compact landing feature surface stable", () => {
    expect(landingFeatureCardVariants()).toBe(
      `${landingPaperCard} p-6 space-y-3 transition-transform hover:-translate-y-0.5`
    )
  })

  it("adds spacious responsive padding without changing the shared surface", () => {
    expect(landingFeatureCardVariants({ size: "spacious" })).toBe(
      `${landingPaperCard} p-6 md:p-8 space-y-3 transition-transform hover:-translate-y-0.5`
    )
  })
})
