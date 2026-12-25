import { describe, expect, it } from "vitest"
import { formatBibliography } from "./bibliography-format"
import type { BibliographyRun } from "./bibliography-runs"
import { CITATION_STYLES, type BibliographyEntry } from "./references"

const entries: BibliographyEntry[] = [
  { key: "vaswani", type: "article", title: "Attention is all you need", authors: ["Vaswani, Ashish", "Shazeer, Noam", "Parmar, Niki"], year: 2017, venue: "Journal of ML", volume: "12", issue: "3", pages: "34-56", doi: "10.1000/xyz123" },
  { key: "knuth", type: "book", title: "The Art of Computer Programming", authors: ["Knuth, Donald E."], year: 1997, publisher: "Addison-Wesley", edition: "3rd" },
  { key: "he", type: "inproceedings", title: "Deep residual learning", authors: ["He, Kaiming", "Zhang, Xiangyu"], year: 2016, venue: "CVPR", pages: "770-778" },
  { key: "typst", type: "web", title: "Typst documentation", year: 2024, venue: "typst.app", url: "https://typst.app/docs", accessed: "2026-01-02" },
]
const bibliographyRunsText = (runs: readonly BibliographyRun[]) => runs.map((run) => run.text).join("")
const byKey = new Map(entries.map((entry) => [entry.key, entry]))
const order = ["vaswani", "knuth", "he", "typst"]

function lines(style: (typeof CITATION_STYLES)[number]): string[] {
  return formatBibliography(byKey, style, order).map((item) => `${item.label ? `${item.label} ` : ""}${bibliographyRunsText(item.runs)}`)
}

describe("formatBibliography", () => {
  it("formats IEEE in citation order with bracketed labels", () => {
    expect(lines("ieee")).toEqual([
      "[1] A. Vaswani, N. Shazeer, and N. Parmar, “Attention is all you need,” Journal of ML, vol. 12, no. 3, pp. 34–56, 2017. doi: 10.1000/xyz123.",
      "[2] D. E. Knuth, The Art of Computer Programming, 3rd ed., Addison-Wesley, 1997.",
      "[3] K. He and X. Zhang, “Deep residual learning,” in CVPR, 2016, pp. 770–778.",
      "[4] “Typst documentation,” typst.app, 2024. Accessed: 2026-01-02. [Online]. Available: https://typst.app/docs",
    ])
  })

  it("sorts author-date styles alphabetically, title first when there is no author", () => {
    expect(lines("apa")).toEqual([
      "He, K., & Zhang, X. (2016). Deep residual learning. In CVPR (pp. 770–778).",
      "Knuth, D. E. (1997). The Art of Computer Programming (3rd ed.). Addison-Wesley.",
      "Typst documentation (2024). typst.app. https://typst.app/docs",
      "Vaswani, A., Shazeer, N., & Parmar, N. (2017). Attention is all you need. Journal of ML, 12(3), 34–56. https://doi.org/10.1000/xyz123",
    ])
    expect(lines("chicago-author-date")[2]).toBe("“Typst documentation.” 2024. typst.app. https://typst.app/docs.")
  })

  it("italicizes containers and links DOIs", () => {
    const [item] = formatBibliography(byKey, "apa", ["vaswani"])
    expect(item.runs.filter((run) => run.italic).map((run) => run.text)).toEqual(["Journal of ML", "12"])
    expect(item.runs.find((run) => run.href)?.href).toBe("https://doi.org/10.1000/xyz123")
  })

  it("lists only cited entries and formats every style without stray punctuation", () => {
    for (const style of CITATION_STYLES) {
      const items = formatBibliography(byKey, style, ["he", "missing"])
      expect(items.map((item) => item.key)).toEqual(["he"])
      const text = bibliographyRunsText(items[0].runs)
      expect(text, style).not.toMatch(/ {2}|\.\.|^[\s.,]|\s$| [.,]/)
      expect(text, style).toContain("Deep residual learning")
    }
  })
})
