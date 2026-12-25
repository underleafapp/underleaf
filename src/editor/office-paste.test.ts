import { describe, expect, it } from "vitest"
import { cleanOfficeHtml, rtfToText } from "./office-paste"

const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body>
<p class=MsoTitle>Report</p>
<p class=MsoListParagraphCxSpFirst style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span>First</p>
<p class=MsoListParagraphCxSpMiddle style='mso-list:l0 level2 lfo1'><span style='mso-list:Ignore'>o<span>&nbsp;</span></span>Nested</p>
<p class=MsoListParagraphCxSpLast style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>·<span>&nbsp;</span></span>Second</p>
<p class=MsoNormal>After<o:p></o:p></p>
<p class=MsoListParagraph style='mso-list:l1 level1 lfo2'><span style='mso-list:Ignore'>1.<span>&nbsp;</span></span>One</p>
</body></html>`

describe("office paste", () => {

  it("turns Word's list paragraphs into nested lists with no typed bullets", () => {
    const document = new DOMParser().parseFromString(cleanOfficeHtml(WORD), "text/html")
    expect(document.querySelector("h1")?.textContent).toBe("Report")
    const top = document.querySelector("body > ul")!
    expect(Array.from(top.children).map((li) => li.firstChild?.textContent?.trim())).toEqual(["First", "Second"])
    expect(top.querySelector("li > ul > li")?.textContent?.trim()).toBe("Nested")
    expect(document.querySelector("ol > li")?.textContent?.trim()).toBe("One")
    expect(document.body.textContent).not.toContain("·")
    expect(document.body.innerHTML).not.toContain("o:p")
  })

  it("drops Google Docs' bold wrapper and keeps its styled marks", () => {
    const html = '<b style="font-weight:normal;" id="docs-internal-guid-abc"><p><span style="font-weight:700">Bold</span> <span style="font-style:italic">it</span> plain</p></b>'
    const out = cleanOfficeHtml(html)
    expect(out).not.toContain("<b ")
    expect(out).toContain("<strong>")
    expect(out).toContain("<em>")
  })

  it("reads the text of an RTF-only clipboard", () => {
    const rtf = "{\\rtf1\\ansi{\\fonttbl{\\f0 Helvetica;}}{\\colortbl;\\red0\\green0\\blue0;}\\f0 Hello \\b world\\b0\\par Caf\\'e9 \\u8364?\\par}"
    expect(rtfToText(rtf)).toBe("Hello world\nCafé €")
    expect(rtfToText("not rtf")).toBe("")
  })
})

describe("Word lists whose bullet lost its span", () => {
  it("drops the typed-out bullet and spaces", () => {
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body><p class=MsoListParagraphCxSpFirst style='mso-list:l0 level1 lfo1'><span style='font-family:Symbol'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp;</span></span>First</p><p class=MsoListParagraphCxSpLast style='mso-list:l0 level1 lfo1'><span style='font-family:Symbol'>·&nbsp;&nbsp;&nbsp; </span>Second</p></body></html>`
    const out = cleanOfficeHtml(html)
    expect(out).toContain("<ul>")
    expect(out).not.toContain("·")
    expect(out).toContain("First")
  })
})
