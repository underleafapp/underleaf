import { describe, expect, it } from "vitest"
import { PUBLISHING_SCHEMA } from "@underleaf/document-core/schema"
import { draftFromFrontMatter, frontMatterFromDraft, parseKeywords, removeAffiliation, toggleAffiliation } from "./front-matter-form"

describe("front matter form", () => {
  it("round-trips a full front matter", () => {
    const frontMatter = {
      title: "T", subtitle: "S", date: "2026",
      authors: [{ name: "A", affiliations: [0, 1], email: "a@x.org", orcid: "0000-0002-1825-0097", corresponding: true }, { name: "B", affiliations: [1] }],
      affiliations: ["One", "Two"], abstract: "Abs", keywords: ["k1", "k2"],
    }
    expect(frontMatterFromDraft(draftFromFrontMatter(frontMatter))).toEqual(frontMatter)
  })

  it("saves nothing for an empty draft and drops blank rows", () => {
    expect(frontMatterFromDraft(draftFromFrontMatter(undefined))).toBeUndefined()
    const draft = { ...draftFromFrontMatter(undefined), authors: [{ name: " ", affiliations: [], email: "", orcid: "", corresponding: false }], affiliations: ["  "], title: " Hi " }
    expect(frontMatterFromDraft(draft)).toEqual({ title: "Hi" })
  })

  it("drops a half-typed e-mail or ORCID so the document stays savable", () => {
    const draft = { ...draftFromFrontMatter(undefined), authors: [{ name: "A", affiliations: [], email: "a@", orcid: "0000-12", corresponding: false }] }
    const saved = frontMatterFromDraft(draft)
    expect(saved).toEqual({ authors: [{ name: "A" }] })
    expect(PUBLISHING_SCHEMA.safeParse({ frontMatter: saved }).success).toBe(true)
  })

  it("keeps affiliation slots a author points at and ignores out-of-range marks", () => {
    const draft = { ...draftFromFrontMatter(undefined), affiliations: ["", "Two"], authors: [{ name: "A", affiliations: [0, 5], email: "", orcid: "", corresponding: false }] }
    expect(frontMatterFromDraft(draft)).toEqual({ authors: [{ name: "A", affiliations: [0] }], affiliations: ["Affiliation 1", "Two"] })
  })

  it("re-indexes authors when an affiliation is removed", () => {
    const draft = { ...draftFromFrontMatter(undefined), affiliations: ["a", "b", "c"], authors: [{ name: "A", affiliations: [0, 2], email: "", orcid: "", corresponding: false }, { name: "B", affiliations: [1], email: "", orcid: "", corresponding: false }] }
    const next = removeAffiliation(draft, 1)
    expect(next.affiliations).toEqual(["a", "c"])
    expect(next.authors.map((author) => author.affiliations)).toEqual([[0, 1], []])
  })

  it("parses keywords and toggles affiliations", () => {
    expect(parseKeywords("a, b;c\n , d")).toEqual(["a", "b", "c", "d"])
    expect(toggleAffiliation([0, 2], 1)).toEqual([0, 1, 2])
    expect(toggleAffiliation([0, 1], 0)).toEqual([1])
  })
})
