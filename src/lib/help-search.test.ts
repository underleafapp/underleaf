import { describe, it, expect } from "vitest"
import { searchHelpContent, slugify } from "./help-search"

describe("slugify", () => {
  it("converts text to URL-friendly slug", () => {
    expect(slugify("Hello World")).toBe("hello-world")
    expect(slugify("Getting Started")).toBe("getting-started")
  })

  it("handles special characters", () => {
    expect(slugify("What's New?")).toBe("what-s-new")
  })

  it("trims leading and trailing hyphens", () => {
    expect(slugify("—test—")).toBe("test")
  })

  it("handles empty string", () => {
    expect(slugify("")).toBe("")
  })
})

describe("searchHelpContent", () => {
  it("returns empty array for empty query", () => {
    expect(searchHelpContent("")).toEqual([])
    expect(searchHelpContent("   ")).toEqual([])
  })

  it("finds results by section heading match", () => {
    const results = searchHelpContent("What is Underleaf")
    expect(results.length).toBeGreaterThan(0)
    expect(results.some(r => r.sectionHeading.toLowerCase().includes("what is underleaf"))).toBe(true)
  })

  it("finds results by content match", () => {
    const results = searchHelpContent("blocks")
    expect(results.length).toBeGreaterThan(0)
  })

  it("is case-insensitive", () => {
    const upper = searchHelpContent("BLOCKS")
    const lower = searchHelpContent("blocks")
    expect(upper.length).toBe(lower.length)
  })

  it("returns results with correct shape", () => {
    const results = searchHelpContent("typst")
    for (const r of results) {
      expect(r).toHaveProperty("topic")
      expect(r).toHaveProperty("topicTitle")
      expect(r).toHaveProperty("sectionHeading")
      expect(r).toHaveProperty("sectionSlug")
      expect(r).toHaveProperty("snippet")
    }
  })
})
