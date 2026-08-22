import { describe, it, expect } from "vitest"
import {
  renderHeading, renderParagraph,
  renderSection, renderCode, renderTable, renderHr, renderProblem,
  renderCallout, renderDefinition, renderBlockquote, renderContact,
  renderExperience, renderEducation, renderProject, renderList,
  renderFootnote, renderRef, renderBibliography, renderShape,
} from "./block-variants"

describe("renderHeading", () => {
  it("renders plain headings at different levels", () => {
    expect(renderHeading({ text: "Introduction", level: 1 })).toBe("= Introduction")
    expect(renderHeading({ text: "Subsection", level: 2 })).toBe("== Subsection")
    expect(renderHeading({ text: "Sub-sub", level: 3 })).toBe("=== Sub-sub")
  })

  it("renders decorative heading with accent color and label", () => {
    const res = renderHeading({ text: "Features", variant: "decorative", accentColor: "#6366f1", label: "sec:features" })
    expect(res).toContain('rgb("#6366f1")')
    expect(res).toContain("Features")
    expect(res).toContain("<sec:features>")
  })

  it("returns empty string when text is empty", () => {
    expect(renderHeading({ text: "" })).toBe("")
    expect(renderHeading({ text: "   " })).toBe("")
  })
})

describe("renderParagraph", () => {
  it("renders markdown content", () => {
    const res = renderParagraph({ content: "Hello **world**" })
    expect(res).toContain("#strong[world]")
  })

  it("aligns paragraph when alignment provided", () => {
    const res = renderParagraph({ content: "Centered text", alignment: "center" })
    expect(res).toContain("#align(center)")
  })

  it("returns empty string for empty content", () => {
    expect(renderParagraph({ content: "" })).toBe("")
  })
})

describe("renderSection", () => {
  it("renders plain section with heading and content", () => {
    const result = renderSection({ heading: "Intro", content: "Hello world" })
    expect(result).toContain("= Intro")
    expect(result).toContain("Hello world")
  })

  it("renders decorative variant", () => {
    const result = renderSection({ heading: "Deco", content: "Content" }, "decorative")
    expect(result).toContain("4f46e5")
    expect(result).toContain("Deco")
    expect(result).toContain("Content")
  })

  it("renders decorative variant with custom accent color", () => {
    const result = renderSection({ heading: "Deco", content: "Content", accentColor: "#ff0000" }, "decorative")
    expect(result).toContain('rgb("#ff0000")')
    expect(result).not.toContain("4f46e5")
  })

  it("falls back to global accent color for decorative variant", () => {
    const result = renderSection({ heading: "Deco", content: "Content" }, "decorative", { accentColor: "#00ff00" })
    expect(result).toContain('rgb("#00ff00")')
    expect(result).not.toContain("4f46e5")
  })

  it("prefers block accent color over global accent color", () => {
    const result = renderSection({ heading: "Deco", content: "Content", accentColor: "#ff0000" }, "decorative", { accentColor: "#00ff00" })
    expect(result).toContain('rgb("#ff0000")')
    expect(result).not.toContain('rgb("#00ff00")')
  })

  it("ignores accent color for plain variant", () => {
    const result = renderSection({ heading: "H", content: "C", accentColor: "#ff0000" }, "plain", { accentColor: "#00ff00" })
    expect(result).toContain("= H")
    expect(result).not.toContain("rgb(")
  })

  it("respects heading level", () => {
    expect(renderSection({ heading: "H", content: "", level: 2 })).toContain("== H")
    expect(renderSection({ heading: "H", content: "", level: 3 })).toContain("=== H")
  })

  it("uses level 1 by default", () => {
    expect(renderSection({ heading: "H", content: "" })).toContain("= H")
  })

  it("aligns content when alignment provided", () => {
    const result = renderSection({ heading: "H", content: "text", alignment: "right" })
    expect(result).toContain("align(right)")
  })

  it("escapes special characters in heading", () => {
    const result = renderSection({ heading: "$pecial", content: "" })
    expect(result).toContain("\\$pecial")
  })

  it("attaches label to the heading", () => {
    const result = renderSection({ heading: "Intro", content: "Hello world", label: "sec:intro" })
    expect(result).toContain("= Intro <sec:intro>")
  })

  it("attaches label to the heading at the requested level", () => {
    const result = renderSection({ heading: "H", content: "", level: 2, label: "sec:sub" })
    expect(result).toContain("== H <sec:sub>")
  })

  it("attaches label after decorative heading block", () => {
    const result = renderSection({ heading: "Deco", content: "Content", label: "sec:deco" }, "decorative")
    expect(result).toContain("}) <sec:deco>")
  })

  it("keeps label attached to the heading inside a backgrounded section", () => {
    const result = renderSection({ heading: "Intro", content: "Hello world", label: "sec:intro", backgroundColor: "#ff0000" })
    expect(result).toContain("= Intro <sec:intro>")
  })

  it("attaches label after content when heading is missing", () => {
    const result = renderSection({ heading: "", content: "Body only", label: "sec:body" })
    expect(result).toBe("#align(left)[\n  Body only\n]\n<sec:body>")
  })

  it("omits label when section renders nothing", () => {
    expect(renderSection({ heading: "", content: "", label: "sec:empty" })).toBe("")
  })

  it("sanitizes label names", () => {
    const result = renderSection({ heading: "Intro", content: "", label: "My Section!" })
    expect(result).toContain("= Intro <My-Section>")
  })

  it("omits whitespace-only labels", () => {
    expect(renderSection({ heading: "Intro", content: "" })).not.toContain("<")
  })
})

describe("renderCode", () => {
  it("renders code block with language", () => {
    const result = renderCode({ language: "ts", code: "const x = 1" })
    expect(result).toContain("```ts")
    expect(result).toContain("const x = 1")
  })

  it("defaults to text language", () => {
    const result = renderCode({ language: "", code: "plain" })
    expect(result).toContain("```text")
    expect(result).toContain("plain")
  })

  it("renders code block with line numbers", () => {
    const result = renderCode({ language: "js", code: "a\nb\nc" }, undefined, { lineNumbers: true })
    expect(result).toBe("```js\n1 │ a\n2 │ b\n3 │ c\n```")
  })

  it("renders code block without line numbers when disabled", () => {
    const result = renderCode({ language: "js", code: "a" }, undefined, { lineNumbers: false })
    expect(result).toBe("```js\na\n```")
  })

  it("renders code block without wrapping figure", () => {
    const result = renderCode({ language: "js", code: "a" })
    expect(result).toBe("```js\na\n```")
  })

  it("wraps labeled code in a referenceable figure", () => {
    const result = renderCode({ language: "ts", code: "const x = 1", label: "code:x" })
    expect(result).toContain("#figure(")
    expect(result).toContain("const x = 1")
    expect(result).toContain("caption: none")
  })

  it("omits figure numbering for labeled code when figureLabels are disabled", () => {
    const result = renderCode({ language: "js", code: "a", label: "code:x" }, undefined, { figureLabels: false })
    expect(result).toContain("#figure(")
    expect(result).toContain("numbering: none")
    expect(result).not.toContain("supplement: [Figure]")
  })

  it("uses 4-tick delimiters when code contains a 3-tick run", () => {
    const result = renderCode({ language: "md", code: "```\ninner\n```" })
    expect(result).toBe("````md\n```\ninner\n```\n````")
  })

  it("uses 5-tick delimiters when code contains a 4-tick run", () => {
    const result = renderCode({ language: "md", code: "````\ninner\n````" })
    expect(result).toBe("`````md\n````\ninner\n````\n`````")
  })

  it("keeps 3-tick delimiters for single backticks", () => {
    const result = renderCode({ language: "md", code: "`single`" })
    expect(result).toBe("```md\n`single`\n```")
  })

  it("uses 3-tick delimiters for code without backticks", () => {
    const result = renderCode({ language: "js", code: "a\nb" })
    expect(result).toBe("```js\na\nb\n```")
  })

  it("applies backtick-safe delimiters with line numbers", () => {
    const result = renderCode({ language: "md", code: "```\nx\n```" }, undefined, { lineNumbers: true })
    expect(result).toBe("````md\n1 │ ```\n2 │ x\n3 │ ```\n````")
  })
})

describe("renderTable", () => {
  it("renders default table with headers and rows", () => {
    const result = renderTable({ caption: "", headers: ["A", "B"], rows: [["1", "2"]], showHeader: true })
    expect(result).toContain("#table(")
    expect(result).toContain("0.5pt")
    expect(result).toContain("A")
    expect(result).toContain("1")
  })

  it("renders minimal variant without strokes", () => {
    const result = renderTable({ caption: "", headers: ["A"], rows: [["1"]] }, "minimal")
    expect(result).toContain("stroke: none")
  })

  it("wraps in figure when caption provided", () => {
    const result = renderTable({ caption: "My Table", headers: [], rows: [] })
    expect(result).toContain("#figure(")
    expect(result).toContain("My Table")
  })

  it("handles showHeader=false", () => {
    const result = renderTable({ caption: "", headers: ["A"], rows: [["1"]], showHeader: false })
    expect(result).not.toContain("table.cell")
  })

  it("handles empty rows", () => {
    const result = renderTable({ caption: "", headers: [], rows: [] })
    expect(result).toContain("columns: (auto)")
  })

  it("wraps a labeled table without caption in a referenceable figure", () => {
    const result = renderTable({ caption: "", headers: ["A"], rows: [["1"]], label: "tab:x" })
    expect(result).toContain("#figure(")
    expect(result).toContain("caption: none")
  })
})

describe("renderHr", () => {
  it("renders default line", () => {
    expect(renderHr()).toContain("#line(length: 100%, stroke: 0.5pt)")
  })

  it("renders dashed variant", () => {
    expect(renderHr("dashed")).toContain("dashed")
  })

  it("renders dotted variant", () => {
    expect(renderHr("dotted")).toContain("dotted")
  })

  it("renders thick variant", () => {
    expect(renderHr("thick")).toContain("3pt")
  })

  it("renders spacer variant", () => {
    expect(renderHr("spacer")).toContain("#v(1em)")
  })
})

describe("renderProblem", () => {
  it("renders standard variant", () => {
    const result = renderProblem({ number: 1, question: "What?", solution: "Ans" })
    expect(result).toContain("== Problem 1")
    expect(result).toContain("What?")
    expect(result).toContain("Ans")
  })

  it("renders compact variant", () => {
    const result = renderProblem({ number: 2, question: "Q?", solution: "A." }, "compact")
    expect(result).toContain("**Problem 2**")
    expect(result).toContain("*A.*")
  })

  it("renders boxed variant", () => {
    const result = renderProblem({ number: 3, question: "Query?", solution: "Answer" }, "boxed")
    expect(result).toContain("block(stroke: 1pt")
    expect(result).toContain("Problem 3")
    expect(result).toContain("Query?")
    expect(result).toContain("Answer")
  })
})

describe("renderCallout", () => {
  it("renders info callout by default", () => {
    const result = renderCallout({ content: "Useful info" })
    expect(result).toContain("3B82F6")
    expect(result).toContain("DBEAFE")
    expect(result).toContain("Useful info")
  })

  it("renders warning callout", () => {
    const result = renderCallout({ content: "Watch out", variant: "warning" })
    expect(result).toContain("F59E0B")
    expect(result).toContain("FEF3C7")
  })

  it("renders tip callout", () => {
    const result = renderCallout({ content: "Pro tip", variant: "tip" })
    expect(result).toContain("10B981")
    expect(result).toContain("D1FAE5")
  })

  it("renders danger callout", () => {
    const result = renderCallout({ content: "Danger", variant: "danger" })
    expect(result).toContain("EF4444")
    expect(result).toContain("FEE2E2")
  })

  it("renders note callout", () => {
    const result = renderCallout({ content: "Note", variant: "note" })
    expect(result).toContain("6B7280")
    expect(result).toContain("F3F4F6")
  })

  it("handles empty content", () => {
    const result = renderCallout({ content: "" })
    expect(result).toBeDefined()
  })
})

describe("renderDefinition", () => {
  it("renders default inline definition", () => {
    const result = renderDefinition({ term: "AI", definition: "Artificial Intelligence" })
    expect(result).toContain("*AI:*")
    expect(result).toContain("Artificial Intelligence")
  })

  it("renders card variant", () => {
    const result = renderDefinition({ term: "API", definition: "Application Programming Interface", variant: "card" })
    expect(result).toContain("stroke: 0.5pt")
    expect(result).toContain("*API*")
  })

  it("renders card variant with background", () => {
    const result = renderDefinition({ term: "TLA", definition: "Three Letter Acronym", variant: "card", cardBackground: "#f0f0f0" })
    expect(result).toContain('fill: rgb("#f0f0f0")')
  })
})

describe("renderBlockquote", () => {
  it("renders default blockquote", () => {
    const result = renderBlockquote({ quote: "To be or not to be" })
    expect(result).toContain("luma(245)")
    expect(result).toContain("To be or not to be")
  })

  it("renders bordered variant", () => {
    const result = renderBlockquote({ quote: "Quote", variant: "bordered" })
    expect(result).toContain("stroke: 0.3pt")
    expect(result).toContain("luma(180)")
  })

  it("renders with citation", () => {
    const result = renderBlockquote({ quote: "Hello", citation: "Shakespeare" })
    expect(result).toContain("Shakespeare")
    expect(result).toContain("align(right)")
  })

  it("renders bordered variant with custom accent color", () => {
    const result = renderBlockquote({ quote: "Styled", variant: "bordered", accentColor: "#ff0000" })
    expect(result).toContain('rgb("#ff0000")')
  })
})

describe("renderContact", () => {
  it("renders full contact info", () => {
    const result = renderContact({ name: "John", title: "Engineer", email: "j@e.com", phone: "123", location: "NYC", links: [{ label: "GitHub", url: "https://github.com" }] })
    expect(result).toContain("John")
    expect(result).toContain("Engineer")
    expect(result).toContain("j\\@e.com")
    expect(result).toContain("123")
    expect(result).toContain("NYC")
    expect(result).toContain("GitHub")
  })

  it("returns empty string for empty contact", () => {
    const result = renderContact({ name: "", title: "", email: "", phone: "", location: "", links: [] })
    expect(result).toBe("")
  })

  it("handles links without label", () => {
    const result = renderContact({ name: "A", title: "", email: "", phone: "", location: "", links: [{ label: "", url: "https://example.com" }] })
    expect(result).toContain("example.com")
  })
})

describe("renderExperience", () => {
  it("renders full experience entry", () => {
    const result = renderExperience({ company: "Acme", location: "SF", role: "Dev", startDate: "2020", endDate: "2023", isCurrent: false, description: "Built things", bullets: ["Feature A", "Feature B"], technologies: ["React", "Rust"] })
    expect(result).toContain("Acme")
    expect(result).toContain("Dev")
    expect(result).toContain("2020")
    expect(result).toContain("2023")
    expect(result).toContain("Feature A")
    expect(result).toContain("React")
  })

  it("returns empty string when company and role are empty", () => {
    const result = renderExperience({ company: "", location: "", role: "", startDate: "", endDate: "", isCurrent: false, description: "", bullets: [], technologies: [] })
    expect(result).toBe("")
  })

  it("renders current position as Present", () => {
    const result = renderExperience({ company: "Co", location: "", role: "Dev", startDate: "2021", endDate: "", isCurrent: true, description: "", bullets: [], technologies: [] })
    expect(result).toContain("Present")
  })
})

describe("renderEducation", () => {
  it("renders full education entry", () => {
    const result = renderEducation({ school: "MIT", degree: "BS", field: "CS", startDate: "2016", endDate: "2020", gpa: "3.9", honors: "Cum Laude", relevantCoursework: "Algorithms" })
    expect(result).toContain("MIT")
    expect(result).toContain("BS")
    expect(result).toContain("CS")
    expect(result).toContain("2016")
    expect(result).toContain("2020")
    expect(result).toContain("3.9")
    expect(result).toContain("Cum Laude")
    expect(result).toContain("Algorithms")
  })

  it("returns empty string when school is empty", () => {
    const result = renderEducation({ school: "", degree: "", field: "", startDate: "", endDate: "", gpa: "", honors: "", relevantCoursework: "" })
    expect(result).toBe("")
  })
})

describe("renderProject", () => {
  it("renders full project entry", () => {
    const result = renderProject({ name: "ProjectX", role: "Lead", url: "https://px.com", description: "A project", technologies: ["Go"], bullets: ["Feature"], startDate: "Jan", endDate: "Mar" })
    expect(result).toContain("ProjectX")
    expect(result).toContain("Lead")
    expect(result).toContain("px.com")
    expect(result).toContain("A project")
    expect(result).toContain("Feature")
    expect(result).toContain("Go")
  })

  it("returns empty string when name is empty", () => {
    const result = renderProject({ name: "", role: "", url: "", description: "", technologies: [], bullets: [], startDate: "", endDate: "" })
    expect(result).toBe("")
  })
})

describe("renderList", () => {
  it("renders unordered list", () => {
    const result = renderList({ items: ["Alpha", "Beta"] })
    expect(result).toContain("- Alpha")
    expect(result).toContain("- Beta")
  })

  it("renders ordered list", () => {
    const result = renderList({ ordered: true, items: ["First", "Second"] })
    expect(result).toContain("+ First")
    expect(result).toContain("+ Second")
  })

  it("renders ordered list with custom start", () => {
    const result = renderList({ ordered: true, items: ["Three"], start: 3 })
    expect(result).toContain("start: 3")
    expect(result).toContain("+ Three")
  })

  it("returns empty string for empty items", () => {
    expect(renderList({ items: [] })).toBe("")
  })

  it("skips empty items", () => {
    const result = renderList({ items: ["A", "", "B"] })
    expect(result).toBe("- A\n- B")
  })

  it("renders items that carry their own nested markdown list without double prefixing", () => {
    const result = renderList({ ordered: false, items: ["- Parent\n  - Child one\n  - Child two", "Other"] })
    expect(result).toBe("- Parent\n  - Child one\n  - Child two\n- Other")
  })

  it("renders plain multi-line items with indented continuation", () => {
    const result = renderList({ ordered: false, items: ["one\ntwo"] })
    expect(result).toBe("- one\n  two")
  })

  it("renders ordered items with nested markdown lists", () => {
    const result = renderList({ ordered: true, items: ["+ First\n  + Nested", "Second"] })
    expect(result).toBe("+ First\n  + Nested\n+ Second")
  })
})

describe("renderFootnote", () => {
  it("renders footnote with content", () => {
    const result = renderFootnote({ content: "See chapter 2" })
    expect(result).toContain("#footnote[")
    expect(result).toContain("See chapter 2")
  })

  it("returns empty string for empty content", () => {
    expect(renderFootnote({ content: "" })).toBe("")
  })

  it("returns empty string for whitespace-only content", () => {
    expect(renderFootnote({ content: "   " })).toBe("")
  })
})

describe("renderRef", () => {
  it("renders reference with target", () => {
    const result = renderRef({ target: "fig:chart" })
    expect(result).toContain('<fig:chart>')
  })

  it("returns empty string for empty target", () => {
    expect(renderRef({ target: "" })).toBe("")
  })

  it("sanitizes target label", () => {
    expect(renderRef({ target: "fig chart" })).toBe("#ref(<fig-chart>)")
    expect(renderRef({ target: "  fig:chart  " })).toBe("#ref(<fig:chart>)")
  })

  it("returns empty string when target is not a valid label", () => {
    expect(renderRef({ target: "!!!" })).toBe("")
  })
})

describe("renderBibliography", () => {
  it("renders entries as a BibTeX source", () => {
    const result = renderBibliography({ entries: [{ key: "k1", title: "Paper", author: "Author", year: "2024", publisher: "Pub", journal: "J", volume: "1", issue: "2", pages: "3-4", url: "https://ex.com", doi: "10.123" }] })
    expect(result).toContain("@article{k1,")
    expect(result).toContain("title = {Paper}")
    expect(result).toContain("author = {Author}")
    expect(result).toContain("year = {2024}")
    expect(result).toContain("publisher = {Pub}")
    expect(result).toContain("journal = {J}")
    expect(result).toContain("number = {2}")
    expect(result).toContain('full: true')
    expect(result).toContain('bytes("')
    expect(result).toContain("\\n")
  })

  it("sanitizes the bib key and escapes braces", () => {
    const result = renderBibliography({ entries: [{ key: "my key }!", title: "{Brace} Paper", author: "", year: "" }] })
    expect(result).toContain("@article{my-key---,")
    expect(result).toContain("title = {\\{Brace\\} Paper}")
  })

  it("renders with title heading", () => {
    const result = renderBibliography({ title: "References", entries: [{ key: "k1", title: "Paper", author: "A", year: "2024" }] })
    expect(result).toContain("= References")
    expect(result).toContain("References")
  })

  it("returns empty string without entries", () => {
    expect(renderBibliography({ entries: [] })).toBe("")
  })

  it("skips entries without key", () => {
    const result = renderBibliography({ entries: [{ key: "", title: "NoKey", author: "", year: "" }] })
    expect(result).toBe("")
  })

  it("merges multiple entries into a single bibliography call", () => {
    const result = renderBibliography({
      entries: [
        { key: "k1", title: "First", author: "A", year: "2020" },
        { key: "k2", title: "Second", author: "B", year: "2021" },
      ],
    })
    expect(result.match(/#bibliography\(/g)?.length).toBe(1)
    expect(result).toContain("@article{k1,")
    expect(result).toContain("@article{k2,")
  })

  it("uniquifies duplicate keys so all entries render", () => {
    const result = renderBibliography({
      entries: [
        { key: "k1", title: "First", author: "A", year: "2020" },
        { key: "k1", title: "Second", author: "B", year: "2021" },
        { key: "k1", title: "Third", author: "C", year: "2022" },
      ],
    })
    expect(result).toContain("@article{k1,")
    expect(result).toContain("@article{k1-2,")
    expect(result).toContain("@article{k1-3,")
    expect(result).toContain("title = {Second}")
    expect(result).toContain("title = {Third}")
  })

  it("uniquifies keys that collide after sanitization", () => {
    const result = renderBibliography({
      entries: [
        { key: "Å", title: "Alpha", author: "A", year: "2020" },
        { key: "Ö", title: "Omega", author: "B", year: "2021" },
      ],
    })
    expect(result).toContain("@article{-,")
    expect(result).toContain("@article{--2,")
  })

  it("preserves non-ASCII author names verbatim", () => {
    const result = renderBibliography({
      entries: [
        { key: "k1", title: "Paper", author: "Åsmund Ødegård", year: "2020" },
        { key: "k2", title: "Paper", author: "田中太郎", year: "2021" },
      ],
    })
    expect(result).toContain("author = {Åsmund Ødegård}")
    expect(result).toContain("author = {田中太郎}")
  })

  it("returns empty string when all entries have empty fields", () => {
    const result = renderBibliography({ entries: [{ key: "k1", title: "", author: "", year: "" }] })
    expect(result).toBe("")
  })
})

describe("renderShape", () => {
  it("renders default rectangle", () => {
    const result = renderShape({})
    expect(result).toContain("#rect(")
    expect(result).toContain("fill: none")
  })

  it("renders circle", () => {
    const result = renderShape({ shapeType: "circle", fill: "#ff0", stroke: "#000", strokeWidth: 2 })
    expect(result).toContain("#circle(")
    expect(result).toContain('#ff0')
    expect(result).toContain('#000')
  })

  it("renders line", () => {
    const result = renderShape({ shapeType: "line", stroke: "#333", strokeWidth: 1 })
    expect(result).toContain("#line(")
    expect(result).toContain("#333")
  })

  it("renders with custom dimensions", () => {
    const result = renderShape({ shapeType: "circle", width: "200pt", height: "200pt" })
    expect(result).toContain("200pt")
  })
})
