import { describe, expect, it } from "vitest"
import { isDefaultTitle, cleanGeneratedTitle } from "./document-title"

describe("document-title utils", () => {
  describe("isDefaultTitle", () => {
    it("returns true for empty or whitespace-only titles", () => {
      expect(isDefaultTitle("")).toBe(true)
      expect(isDefaultTitle("   ")).toBe(true)
      expect(isDefaultTitle(null)).toBe(true)
      expect(isDefaultTitle(undefined)).toBe(true)
    })

    it("returns true for default untitled variations", () => {
      expect(isDefaultTitle("Untitled document")).toBe(true)
      expect(isDefaultTitle("untitled document")).toBe(true)
      expect(isDefaultTitle("Untitled")).toBe(true)
      expect(isDefaultTitle("Document 1")).toBe(true)
      expect(isDefaultTitle("Document 42")).toBe(true)
    })

    it("returns true for generic placeholders", () => {
      expect(isDefaultTitle("Document")).toBe(true)
      expect(isDefaultTitle("Report")).toBe(true)
      expect(isDefaultTitle("Lab Report")).toBe(true)
      expect(isDefaultTitle("Essay")).toBe(true)
      expect(isDefaultTitle("Assignment")).toBe(true)
      expect(isDefaultTitle("Draft")).toBe(true)
    })

    it("returns false for custom titles", () => {
      expect(isDefaultTitle("Quantum Computing Overview")).toBe(false)
      expect(isDefaultTitle("Physics Lab 3 - Osmosis")).toBe(false)
      expect(isDefaultTitle("My Personal Journal 2026")).toBe(false)
      expect(isDefaultTitle("Machine Learning Survey")).toBe(false)
    })
  })

  describe("cleanGeneratedTitle", () => {
    it("cleans surrounding quotes and punctuation", () => {
      expect(cleanGeneratedTitle('"Quantum Computing"')).toBe("Quantum Computing")
      expect(cleanGeneratedTitle("“Deep Learning”")).toBe("Deep Learning")
      expect(cleanGeneratedTitle("'Cell Biology.'")).toBe("Cell Biology")
      expect(cleanGeneratedTitle("**Photosynthesis in Plants**")).toBe("Photosynthesis in Plants")
    })

    it("strips AI prefixes", () => {
      expect(cleanGeneratedTitle("Title: Advanced Robotics")).toBe("Advanced Robotics")
      expect(cleanGeneratedTitle("**Title:** Quantum Mechanics")).toBe("Quantum Mechanics")
      expect(cleanGeneratedTitle("Subject: Economics Report 2026")).toBe("Economics Report 2026")
    })

    it("caps length at MAX_TITLE_CHARS without breaking mid-word", () => {
      const longTitle = "A Very Long Document Title That Exceeds The Maximum Permitted Character Limit For Display"
      const cleaned = cleanGeneratedTitle(longTitle)
      expect(cleaned.length).toBeLessThanOrEqual(60)
      expect(cleaned.endsWith(" ")).toBe(false)
    })

    it("returns empty string for refusal patterns", () => {
      expect(cleanGeneratedTitle("I cannot generate a title")).toBe("")
      expect(cleanGeneratedTitle("Sorry, I am unable to generate a title for this")).toBe("")
      expect(cleanGeneratedTitle("Here is a title: Machine Learning")).toBe("")
      expect(cleanGeneratedTitle("Untitled Document")).toBe("")
      expect(cleanGeneratedTitle("Document")).toBe("")
    })
  })
})
