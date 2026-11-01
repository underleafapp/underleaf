import { describe, expect, it } from "vitest"
import { CONTENT_SCHEMA, PUBLISHING_SCHEMA } from "@underleaf/document-core/schema"
import { checkDocument } from "../document-check"
import { compileDocument, heading, p, text } from "./contract-harness.test-data"

const FRONT_MATTER = {
  title: "On Compact Things",
  subtitle: "A subtitle with $dollars$ & #hashes",
  authors: [
    { name: "Ada Lovelace", affiliations: [0, 1], email: "ada@example.org", orcid: "0000-0002-1825-0097", corresponding: true },
    { name: "Alan Turing", affiliations: [1] },
  ],
  affiliations: ["University of Analytical Engines", "Institute of *Computing*"],
  abstract: "We study compact things.\n\nSecond paragraph of the abstract.",
  keywords: ["compact", "things"],
  date: "October 2026",
}

const body = [heading("intro", 1, "Introduction"), p("p1", text("Body text begins here."))]

describe("front matter", () => {
  it("validates strictly and keeps old publishing settings valid", () => {
    expect(PUBLISHING_SCHEMA.safeParse({}).success).toBe(true)
    expect(PUBLISHING_SCHEMA.safeParse({ frontMatter: FRONT_MATTER }).success).toBe(true)
    expect(PUBLISHING_SCHEMA.safeParse({ frontMatter: { title: "x", extra: 1 } }).success).toBe(false)
    expect(PUBLISHING_SCHEMA.safeParse({ frontMatter: { authors: [{ name: "" }] } }).success).toBe(false)
    expect(PUBLISHING_SCHEMA.safeParse({ frontMatter: { authors: [{ name: "A", orcid: "123" }] } }).success).toBe(false)
    expect(PUBLISHING_SCHEMA.safeParse({ frontMatter: { authors: [{ name: "A", email: "nope" }] } }).success).toBe(false)
  })

  it("reports an affiliation index out of range and keywords without an abstract", () => {
    expect(CONTENT_SCHEMA.safeParse(body).success).toBe(true)
    const codes = (frontMatter: unknown) => checkDocument(body, { frontMatter }).map(({ code, severity }) => `${code}:${severity}`)
    expect(codes(FRONT_MATTER)).toEqual([])
    expect(codes({ authors: [{ name: "A", affiliations: [2] }], affiliations: ["One"] })).toEqual(["front-matter-affiliation-range:error"])
    expect(checkDocument(body, { frontMatter: { authors: [{ name: "A", affiliations: [0] }] } }).map((d) => d.code)).toEqual(["front-matter-affiliation-range"])
    expect(codes({ keywords: ["a"] })).toEqual(["front-matter-abstract-empty:info"])
    expect(codes({ keywords: ["a"], abstract: "  " })).toEqual(["front-matter-abstract-empty:info"])
    expect(codes({ bogus: true })).toEqual(["front-matter-invalid:error"])
  })

  it("renders title, authors with affiliation marks, abstract and keywords at the top of the body", async () => {
    const result = await compileDocument(body, { frontMatter: FRONT_MATTER })
    expect(result.diagnostics.filter((d) => d.severity !== "info")).toEqual([])
    const { compact } = result
    for (const expected of ["OnCompactThings", "Asubtitlewith$dollars$&#hashes", "AdaLovelace1,2,*", "AlanTuring2", "1UniversityofAnalyticalEngines", "2Instituteof*Computing*", "Abstract.Westudycompactthings.", "Secondparagraphoftheabstract.", "Keywords:compact,things", "October2026", "ada@example.org", "0000-0002-1825-0097", "Introduction", "Bodytextbeginshere."]) {
      expect(compact, expected).toContain(expected)
    }
    // Order: title block, abstract, then the body.
    expect(compact.indexOf("OnCompactThings")).toBeLessThan(compact.indexOf("Abstract."))
    expect(compact.indexOf("Keywords:")).toBeLessThan(compact.indexOf("Introduction"))
    const title = result.items.find((item) => item.str.includes("On Compact Things"))!
    const intro = result.items.find((item) => item.str === "Introduction")!
    expect(title.y).toBeGreaterThan(intro.y)
    expect(title.page).toBe(1)
  })

  it("keeps hostile front matter text inert", async () => {
    const result = await compileDocument(body, { frontMatter: { title: "#panic(\"x\") $ \\ ] [", abstract: "#set page(width: 1pt) @nobody <label> `raw`", authors: [{ name: "Eve]#h(1cm)" }], keywords: ["#a"] } })
    expect(result.pages.every((page) => page.width > 500)).toBe(true)
    expect(result.compact).toContain("#panic(“x”)$\\][Eve]#h(1cm)")
    expect(result.compact).toContain("@nobody<label>`raw`")
  })

  it("keeps hostile affiliations, dates, e-mails and subtitles inert", async () => {
    const hostile = "#panic() $x$ ] [ `a` @b <c> \\ *"
    const result = await compileDocument(body, {
      frontMatter: {
        subtitle: hostile, date: hostile, affiliations: [hostile], keywords: [hostile],
        authors: [{ name: hostile, affiliations: [0], email: "a#b$c[d]*e_f@g.h", corresponding: true }],
      },
    })
    expect(result.diagnostics.filter((d) => d.severity !== "info")).toEqual([])
    expect(result.pages.every((page) => page.width > 500)).toBe(true)
    expect(result.compact).toContain("#panic()$x$][`a`@b<c>\\*")
    expect(result.compact).toContain("a#b$c[d]*e_f@g.h")
  })

  it("renders nothing for empty front matter and ignores malformed front matter", async () => {
    const plain = await compileDocument(body, {})
    for (const frontMatter of [{}, { title: "  ", authors: [] }, { bogus: 1 }]) {
      const result = await compileDocument(body, { frontMatter } as never)
      expect(result.compact).toBe(plain.compact)
    }
  })

  it("fills an empty cover page from the front matter but keeps explicit cover values", async () => {
    const result = await compileDocument(body, { frontMatter: FRONT_MATTER, coverPage: { enabled: true, title: "Cover Title", variant: "centered" } })
    const first = result.items.filter((item) => item.page === 1).map((item) => item.str).join("")
    expect(first).toContain("Cover Title")
    expect(first).not.toContain("On Compact Things")
    expect(first).toContain("Ada Lovelace and Alan Turing")
    expect(first).toContain("October 2026")
    expect(first).toContain("A subtitle with")
    // The title block still prints at the start of the body, after the cover.
    const second = result.items.filter((item) => item.page === 2).map((item) => item.str).join("")
    expect(second).toContain("On Compact Things")
  })
})
