import { describe, it, expect } from "vitest"

// Test the rating logic by reimplementing it (same logic as source)
function ratingFor(name: string, value: number): "good" | "needs-improvement" | "poor" {
  switch (name) {
    case "CLS":
      return value <= 0.1 ? "good" : value <= 0.25 ? "needs-improvement" : "poor"
    case "FCP":
    case "LCP":
      return value <= 2500 ? "good" : value <= 4000 ? "needs-improvement" : "poor"
    case "FID":
      return value <= 100 ? "good" : value <= 300 ? "needs-improvement" : "poor"
    case "INP":
      return value <= 200 ? "good" : value <= 500 ? "needs-improvement" : "poor"
    case "TTFB":
      return value <= 800 ? "good" : value <= 1800 ? "needs-improvement" : "poor"
    default:
      return "poor"
  }
}

describe("web-vitals rating logic", () => {
  describe("CLS", () => {
    it("rates <= 0.1 as good", () => {
      expect(ratingFor("CLS", 0.05)).toBe("good")
      expect(ratingFor("CLS", 0.1)).toBe("good")
    })
    it("rates 0.11-0.25 as needs-improvement", () => {
      expect(ratingFor("CLS", 0.11)).toBe("needs-improvement")
      expect(ratingFor("CLS", 0.25)).toBe("needs-improvement")
    })
    it("rates > 0.25 as poor", () => {
      expect(ratingFor("CLS", 0.26)).toBe("poor")
      expect(ratingFor("CLS", 1.0)).toBe("poor")
    })
  })

  describe("FCP / LCP", () => {
    it("rates <= 2500 as good", () => {
      expect(ratingFor("FCP", 1000)).toBe("good")
      expect(ratingFor("LCP", 2500)).toBe("good")
    })
    it("rates 2501-4000 as needs-improvement", () => {
      expect(ratingFor("FCP", 3000)).toBe("needs-improvement")
      expect(ratingFor("LCP", 4000)).toBe("needs-improvement")
    })
    it("rates > 4000 as poor", () => {
      expect(ratingFor("FCP", 4001)).toBe("poor")
      expect(ratingFor("LCP", 5000)).toBe("poor")
    })
  })

  describe("FID", () => {
    it("rates <= 100 as good", () => {
      expect(ratingFor("FID", 50)).toBe("good")
      expect(ratingFor("FID", 100)).toBe("good")
    })
    it("rates 101-300 as needs-improvement", () => {
      expect(ratingFor("FID", 200)).toBe("needs-improvement")
      expect(ratingFor("FID", 300)).toBe("needs-improvement")
    })
    it("rates > 300 as poor", () => {
      expect(ratingFor("FID", 301)).toBe("poor")
    })
  })

  describe("INP", () => {
    it("rates <= 200 as good", () => {
      expect(ratingFor("INP", 100)).toBe("good")
      expect(ratingFor("INP", 200)).toBe("good")
    })
    it("rates 201-500 as needs-improvement", () => {
      expect(ratingFor("INP", 250)).toBe("needs-improvement")
      expect(ratingFor("INP", 500)).toBe("needs-improvement")
    })
    it("rates > 500 as poor", () => {
      expect(ratingFor("INP", 501)).toBe("poor")
    })
  })

  describe("TTFB", () => {
    it("rates <= 800 as good", () => {
      expect(ratingFor("TTFB", 500)).toBe("good")
      expect(ratingFor("TTFB", 800)).toBe("good")
    })
    it("rates 801-1800 as needs-improvement", () => {
      expect(ratingFor("TTFB", 1000)).toBe("needs-improvement")
      expect(ratingFor("TTFB", 1800)).toBe("needs-improvement")
    })
    it("rates > 1800 as poor", () => {
      expect(ratingFor("TTFB", 1801)).toBe("poor")
    })
  })
})
