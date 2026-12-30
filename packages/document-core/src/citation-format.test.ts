import { describe, expect, it } from "vitest"
import { isNumericCitationStyle, loadCitationStyle } from "./citation-format"
import { CITATION_STYLES, type BibliographyEntry } from "./references"

const article: BibliographyEntry = {
  key: "first", type: "article", title: "A method", authors: ["Smith, Jane", "Jones, Sam", "Lee, Alex"],
  year: 2020, venue: "Journal of Methods", volume: "12", pages: "34-56", doi: "10.1000/xyz123",
}
const second: BibliographyEntry = { ...article, key: "second", title: "Z method" }
const entries = new Map([[article.key, article], [second.key, second]])

describe("CSL citation styles", () => {
  it("formats citations and a cited-only bibliography in all ten styles", async () => {
    for (const style of CITATION_STYLES) {
      const format = await loadCitationStyle(style)
      const result = format(entries, [{ keys: [article.key, "missing"] }])
      expect(result.labels[0], style).not.toMatch(/^(?:\s*|\[\?\])$/)
      expect(result.bibliography.map(({ key }) => key), style).toEqual(["first"])
      expect(result.bibliography[0].html, style).toMatch(/a method/i)
    }
  })

  it("disambiguates works with the same author and year", async () => {
    const format = await loadCitationStyle("apa")
    const result = format(entries, [{ keys: ["second"] }, { keys: ["first"], prose: true, locator: "p. 4" }])
    expect(result.labels[0]).toContain("Smith et al., 2020b")
    expect(result.labels[1]).toContain("2020a, p. 4")
    expect(result.bibliography.map(({ key }) => key)).toEqual(["first", "second"])
    expect(result.bibliography[0].html).toContain("<i>Journal of Methods")
    expect(result.bibliography[0].html).toContain('href="https://doi.org/10.1000/xyz123"')
  })

  it("collapses consecutive numeric citations and handles special-looking keys", async () => {
    const format = await loadCitationStyle("vancouver")
    const items = new Map(["constructor", "hasOwnProperty", "one", "two"].map((key) => [key, { ...article, key }]))
    const result = format(items, [{ keys: [...items.keys()] }])
    expect(result.labels[0]).toMatch(/1[–-]4/)
    expect(result.bibliography.map(({ key }) => key)).toEqual([...items.keys()])
  })

  it("keeps authors in prose citations without printing empty CSL forms", async () => {
    const other = { ...second, authors: ["Lee, Alex"] }
    const items = new Map([[article.key, article], [other.key, other]])
    for (const style of CITATION_STYLES.filter(isNumericCitationStyle)) {
      const format = await loadCitationStyle(style)
      const groups = [{ keys: ["first"], prose: true }, { keys: ["first", "second"], locator: "p. 4", prose: true }]
      const result = format(items, groups)
      expect(result.labels[0], style).toMatch(/Smith et al\. .*\d/)
      expect(result.labels[1], style).toMatch(/Smith et al\..*; Lee .*\d/)
      expect(result.labels.join(), style).not.toContain("NO_PRINTED_FORM")
      expect(format(new Map(items), [...groups]), style).toBe(result)
    }
    const mla = await loadCitationStyle("mla")
    expect(mla(items, [{ keys: ["second"], prose: true }]).labels).toEqual(["Lee"])
  })
})
