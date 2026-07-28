import { describe, it, expect } from "vitest"

describe("help-content", () => {
  it("guides array contains expected entries", async () => {
    const { guides } = await import("./help-content")
    expect(guides.length).toBeGreaterThanOrEqual(5)

    const slugs = guides.map(g => g.slug)
    expect(slugs).toContain("getting-started")
    expect(slugs).toContain("block-types")
    expect(slugs).toContain("keyboard-shortcuts")
    expect(slugs).toContain("tips")
    expect(slugs).toContain("about")
  })

  it("each guide has required fields", async () => {
    const { guides } = await import("./help-content")
    for (const guide of guides) {
      expect(guide.slug).toBeTruthy()
      expect(guide.title).toBeTruthy()
      expect(guide.description).toBeTruthy()
    }
  })

  it("guide content sections have valid structure", async () => {
    const { guideContent } = await import("./help-content")
    const keys = Object.keys(guideContent)
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) {
      const entry = guideContent[key]
      expect(entry.title).toBeTruthy()
      const sections = entry.sections
      expect(Array.isArray(sections)).toBe(true)
      for (const section of sections) {
        expect(section.heading).toBeTruthy()
        expect(Array.isArray(section.content)).toBe(true)
      }
    }
  })
})
