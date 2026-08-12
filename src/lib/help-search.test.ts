import { describe, it, expect } from "vitest"
import { searchHelpContent, slugify } from "./help-search"

describe("slugify", () => {
  it("converts text to URL-friendly slug", () => {
    expect(slugify("Hello World")).toBe("hello-world")
    expect(slugify("Getting Started")).toBe("getting-started")
  })

  it("handles special characters", () => {
    expect(slugify("What's New?")).toBe("whats-new")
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

  it("keeps the full heading as the snippet for a heading match", () => {
    const results = searchHelpContent("What is Underleaf")
    const exact = results.find((r) => r.sectionHeading.toLowerCase().includes("what is underleaf"))
    expect(exact).toBeDefined()
    expect(exact!.snippet).toBe(exact!.sectionHeading)
  })

  it("truncates the snippet around a deep content match with ellipses", () => {
    const results = searchHelpContent("import")
    const deep = results.find((r) => r.snippet.includes("…"))
    expect(deep).toBeDefined()
    expect(deep!.snippet).not.toContain("undefined")
    expect(deep!.snippet.length).toBeLessThanOrEqual(121)
  })

  it("keeps snippets short for content matches", () => {
    const results = searchHelpContent("URL")
    for (const r of results) {
      expect(r.snippet.length).toBeGreaterThan(0)
      expect(r.snippet.length).toBeLessThanOrEqual(121)
    }
  })
})
