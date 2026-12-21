import { describe, expect, it } from "vitest"
import { coverFieldsFromFrontMatter, documentHasCover, frontMatterFromCover, openingParagraphs } from "./opener"

describe("one opener: cover or title block", () => {
  const frontMatter = {
    title: "Self-Attention",
    subtitle: "A visual study guide",
    authors: [{ name: "Ada Lovelace", affiliations: [0] }, { name: "Alan Turing" }, { name: "Grace Hopper" }],
    affiliations: ["State University"],
    abstract: "First paragraph.\n\nSecond paragraph.",
    keywords: ["attention", "transformers"],
    date: "7 December 2026",
  }

  it("fills a cover from the title block", () => {
    expect(coverFieldsFromFrontMatter(frontMatter)).toEqual({
      title: "Self-Attention",
      subject: "A visual study guide",
      author: "Ada Lovelace, Alan Turing and Grace Hopper",
      college: "State University",
      date: "7 December 2026",
    })
    expect(coverFieldsFromFrontMatter(undefined)).toEqual({})
  })

  it("keeps the abstract and keywords as paragraphs for after the cover", () => {
    expect(openingParagraphs(frontMatter)).toEqual([
      { label: "Abstract.", text: "First paragraph." },
      { label: "", text: "Second paragraph." },
      { label: "Keywords:", text: "attention, transformers" },
    ])
    expect(openingParagraphs({ title: "Only a title" })).toEqual([])
  })

  it("makes a title block from a cover, keeping what the title block already had", () => {
    expect(frontMatterFromCover({ kind: "cover", title: "Report", subject: "Q4", author: "Ada and Alan", college: "Acme", date: "Today" })).toEqual({
      title: "Report",
      subtitle: "Q4",
      affiliations: ["Acme"],
      authors: [{ name: "Ada", affiliations: [0] }, { name: "Alan", affiliations: [0] }],
      date: "Today",
    })
    expect(frontMatterFromCover({ title: "New" }, { title: "Old", abstract: "Kept." })).toEqual({ title: "New", abstract: "Kept." })
    expect(frontMatterFromCover({ kind: "cover" })).toBeUndefined()
  })

  it("knows a cover block and the older cover setting", () => {
    expect(documentHasCover([{ type: "entry", kind: "cover" }], {})).toBe(true)
    expect(documentHasCover([{ type: "entry", kind: "memo" }], { coverPage: { enabled: true } })).toBe(true)
    expect(documentHasCover([{ type: "p" }], { coverPage: { enabled: false } })).toBe(false)
  })
})

describe("fields too long for the other opener", () => {
  it("are cut to what the receiving field holds, so the document still saves", () => {
    const made = frontMatterFromCover({ title: "T", author: "A".repeat(300), date: "D".repeat(300) })
    expect(made?.authors?.[0]?.name).toHaveLength(200)
    expect(made?.date).toHaveLength(100)
    const many = { title: "T", authors: Array.from({ length: 100 }, (_, i) => ({ name: `Author number ${i}` })) }
    expect(coverFieldsFromFrontMatter(many).author!.length).toBeLessThanOrEqual(500)
  })
})
