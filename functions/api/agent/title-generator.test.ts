// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  extractPlateTextPreview,
  generateDocumentTitleWithGemini,
  GEMINI_TITLE_MODEL,
} from "./title-generator"

const mocks = vi.hoisted(() => ({
  generateContent: vi.fn(),
}))

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = {
      generateContent: mocks.generateContent,
    }
  },
}))

describe("title-generator", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("extractPlateTextPreview", () => {
    it("returns empty string for non-array or empty nodes", () => {
      expect(extractPlateTextPreview([])).toBe("")
      expect(extractPlateTextPreview(null as any)).toBe("")
    })

    it("extracts text from nested Plate nodes", () => {
      const nodes = [
        {
          id: "1",
          type: "h1",
          children: [{ text: "Quantum Teleportation" }],
        },
        {
          id: "2",
          type: "p",
          children: [
            { text: "Entanglement is a phenomenon " },
            { text: "where quantum states correlate." },
          ],
        },
      ]
      expect(extractPlateTextPreview(nodes)).toBe(
        "Quantum Teleportation Entanglement is a phenomenon where quantum states correlate.",
      )
    })

    it("bounds character length to maxChars", () => {
      const nodes = [
        {
          id: "1",
          type: "p",
          children: [{ text: "a".repeat(200) }],
        },
      ]
      expect(extractPlateTextPreview(nodes, 50).length).toBe(50)
    })
  })

  describe("generateDocumentTitleWithGemini", () => {
    it("returns null when no Gemini keys are provided", async () => {
      const result = await generateDocumentTitleWithGemini(
        {},
        "Write a lab report on osmosis",
      )
      expect(result).toBeNull()
      expect(mocks.generateContent).not.toHaveBeenCalled()
    })

    it("calls Gemini with correct model and prompts", async () => {
      mocks.generateContent.mockResolvedValueOnce({
        text: "Osmosis in Potato Cells",
      })

      const result = await generateDocumentTitleWithGemini(
        { GEMINI_API_KEY: "gemini-key" },
        "Draft a biology lab report on osmosis in potato tubers",
      )

      expect(result).toBe("Osmosis in Potato Cells")
      expect(mocks.generateContent).toHaveBeenCalledTimes(1)
      const callArgs = mocks.generateContent.mock.calls[0][0]
      expect(callArgs.model).toBe(GEMINI_TITLE_MODEL)
      expect(callArgs.contents).toContain("Draft a biology lab report")
    })

    it("includes document content excerpt when available", async () => {
      mocks.generateContent.mockResolvedValueOnce({
        text: "Quantum Computing Overview",
      })

      const content = [
        {
          id: "h1",
          type: "h1",
          children: [{ text: "Introduction to Qubits" }],
        },
      ]

      const result = await generateDocumentTitleWithGemini(
        { GEMINI_API_KEY: "gemini-key" },
        "Please polish this section",
        content,
      )

      expect(result).toBe("Quantum Computing Overview")
      const callArgs = mocks.generateContent.mock.calls[0][0]
      expect(callArgs.contents).toContain("Introduction to Qubits")
      expect(callArgs.contents).toContain("Please polish this section")
    })

    it("cleans quotes, markdown, and Title: prefixes from model output", async () => {
      mocks.generateContent.mockResolvedValueOnce({
        text: '**Title:** "Machine Learning Guide."',
      })

      const result = await generateDocumentTitleWithGemini(
        { GEMINI_API_KEY: "gemini-key" },
        "Write a guide on ML",
      )

      expect(result).toBe("Machine Learning Guide")
    })

    it("rotates keys when the first key fails", async () => {
      mocks.generateContent
        .mockRejectedValueOnce(new Error("Rate limit 429"))
        .mockResolvedValueOnce({ text: "Solar Energy Report" })

      const result = await generateDocumentTitleWithGemini(
        { GEMINI_API_KEYS: "key1, key2" },
        "Write about solar panels",
      )

      expect(result).toBe("Solar Energy Report")
      expect(mocks.generateContent).toHaveBeenCalledTimes(2)
    })

    it("returns null when model returns refusal", async () => {
      mocks.generateContent.mockResolvedValueOnce({
        text: "I cannot generate a title for this prompt.",
      })

      const result = await generateDocumentTitleWithGemini(
        { GEMINI_API_KEY: "gemini-key" },
        "asdfghjkl",
      )

      expect(result).toBeNull()
    })
  })
})
