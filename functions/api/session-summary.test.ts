import { describe, it, expect } from "vitest"
import { extractCleanTitle, generateAccomplishmentSummary } from "./agent"

describe("Session Labeling & Accomplishment Summaries", () => {
  describe("extractCleanTitle", () => {
    it("cleans user prompts and returns crisp titles", () => {
      expect(extractCleanTitle("please create a cover page with title 'Physics Lab'")).toBe("Create a cover page with title 'Physics Lab'")
      expect(extractCleanTitle("can you help with formatting the table of contents")).toBe("Help with formatting the table of contents")
      expect(extractCleanTitle("")).toBe("Untitled Chat")
    })
  })

  describe("generateAccomplishmentSummary", () => {
    it("generates action-based accomplishment summary from tool calls", () => {
      const session = {
        messages: [
          { role: "user", content: "Add a bar chart and format TOC" },
          {
            role: "assistant",
            content: [
              { type: "tool-call", toolName: "addBlock", args: { block: { type: "barchart" } } },
              { type: "tool-call", toolName: "updateBlock", args: { block: { type: "toc" } } },
            ],
          },
        ],
      }
      expect(generateAccomplishmentSummary(session)).toBe("Added bar chart & fixed toc formatting")
    })

    it("handles single tool action cleanly", () => {
      const session = {
        messages: [
          { role: "user", content: "Create a cover page" },
          {
            role: "assistant",
            content: [
              { type: "tool-call", toolName: "addBlock", args: { block: { type: "cover" } } },
            ],
          },
        ],
      }
      expect(generateAccomplishmentSummary(session)).toBe("Created cover page")
    })

    it("falls back to cleaned user prompt if no tool actions executed", () => {
      const session = {
        messages: [
          { role: "user", content: "Explain quantum mechanics concepts" },
          { role: "assistant", content: "Quantum mechanics deals with physics at micro scale." },
        ],
      }
      expect(generateAccomplishmentSummary(session)).toBe("Explain quantum mechanics concepts")
    })
  })
})
