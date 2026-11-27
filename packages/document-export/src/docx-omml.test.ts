import { describe, expect, it } from "vitest"
import { Window } from "happy-dom"
import { ommlToLatex } from "./docx-omml"

const M = "http://schemas.openxmlformats.org/officeDocument/2006/math"
const run = (text: string, plain = false) => `<m:r>${plain ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : ""}<m:t>${text}</m:t></m:r>`

function convert(inner: string) {
  const window = new Window()
  const document = new window.DOMParser().parseFromString(`<root xmlns:m="${M}"><m:oMath>${inner}</m:oMath></root>`, "text/xml")
  return ommlToLatex(document.documentElement.firstElementChild as unknown as Element)
}

describe("ommlToLatex", () => {
  it("converts runs, fractions and scripts", () => {
    const result = convert(`<m:sSup><m:e>${run("x")}</m:e><m:sup>${run("2")}</m:sup></m:sSup>${run("=")}<m:f><m:num>${run("a")}</m:num><m:den><m:sSub><m:e>${run("b")}</m:e><m:sub>${run("1")}</m:sub></m:sSub></m:den></m:f>`)
    expect(result).toMatchObject({ latex: "{x}^{2} = \\frac{a}{{b}_{1}}", unsupported: false, text: "x2=ab1" })
  })

  it("converts roots, n-ary operators, delimiters, functions and accents", () => {
    expect(convert(`<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${run("x")}</m:e></m:rad>`).latex).toBe("\\sqrt{x}")
    expect(convert(`<m:rad><m:deg>${run("3")}</m:deg><m:e>${run("x")}</m:e></m:rad>`).latex).toBe("\\sqrt[3]{x}")
    expect(convert(`<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub>${run("i=1")}</m:sub><m:sup>${run("n")}</m:sup><m:e>${run("i")}</m:e></m:nary>`).latex).toBe("\\sum_{i=1}^{n} i")
    expect(convert(`<m:nary><m:sub/><m:sup/><m:e>${run("f")}</m:e></m:nary>`).latex).toBe("\\int f")
    expect(convert(`<m:d><m:dPr><m:begChr m:val="["/><m:endChr m:val="]"/></m:dPr><m:e>${run("a")}</m:e><m:e>${run("b")}</m:e></m:d>`).latex).toBe("\\left[ a , b \\right]")
    expect(convert(`<m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr><m:e>${run("a")}</m:e></m:d>`).latex).toBe("\\left\\{ a \\right.")
    expect(convert(`<m:func><m:fName>${run("sin", true)}</m:fName><m:e>${run("x")}</m:e></m:func>`).latex).toBe("\\sin x")
    expect(convert(`<m:func><m:fName>${run("foo", true)}</m:fName><m:e>${run("x")}</m:e></m:func>`).latex).toBe("\\operatorname{\\mathrm{foo}} x")
    expect(convert(`<m:acc><m:accPr><m:chr m:val="̄"/></m:accPr><m:e>${run("x")}</m:e></m:acc>`).latex).toBe("\\bar{x}")
    expect(convert(`<m:acc><m:e>${run("x")}</m:e></m:acc>`).latex).toBe("\\hat{x}")
  })

  it("maps Greek letters and operators and escapes LaTeX specials", () => {
    expect(convert(run("α≤β×2")).latex).toBe("\\alpha \\le \\beta \\times 2")
    expect(convert(run("50%_#")).latex).toBe("50\\%\\_\\#")
    expect(convert(run("a\\b")).latex).toBe("a\\backslash b")
  })

  it("converts limits, bars, matrices and equation arrays", () => {
    expect(convert(`<m:limLow><m:e>${run("lim", true)}</m:e><m:lim>${run("n")}</m:lim></m:limLow>`).latex).toBe("\\underset{n}{\\lim}")
    expect(convert(`<m:limUpp><m:e>${run("x")}</m:e><m:lim>${run("y")}</m:lim></m:limUpp>`).latex).toBe("\\overset{y}{x}")
    expect(convert(`<m:bar><m:e>${run("x")}</m:e></m:bar>`).latex).toBe("\\overline{x}")
    expect(convert(`<m:sSubSup><m:e>${run("x")}</m:e><m:sub>${run("i")}</m:sub><m:sup>${run("2")}</m:sup></m:sSubSup>`).latex).toBe("{x}_{i}^{2}")
    expect(convert(`<m:m><m:mr><m:e>${run("a")}</m:e><m:e>${run("b")}</m:e></m:mr><m:mr><m:e>${run("c")}</m:e><m:e>${run("d")}</m:e></m:mr></m:m>`).latex).toBe("\\begin{matrix} a & b \\\\ c & d \\end{matrix}")
    expect(convert(`<m:eqArr><m:e>${run("a")}</m:e><m:e>${run("b")}</m:e></m:eqArr>`).latex).toBe("\\begin{aligned} a \\\\ b \\end{aligned}")
  })

  it("reports an element it does not know so the caller can keep the plain text", () => {
    const result = convert(`<m:groupChr><m:e>${run("x")}</m:e></m:groupChr>`)
    expect(result.unsupported).toBe(true)
    expect(result.text).toBe("x")
    expect(convert(`<m:acc><m:accPr><m:chr m:val="?"/></m:accPr><m:e>${run("x")}</m:e></m:acc>`).unsupported).toBe(true)
  })

  it("joins the equations of a display paragraph with line breaks", () => {
    const window = new Window()
    const document = new window.DOMParser().parseFromString(`<root xmlns:m="${M}"><m:oMathPara><m:oMath>${run("a")}</m:oMath><m:oMath>${run("b")}</m:oMath></m:oMathPara></root>`, "text/xml")
    expect(ommlToLatex(document.documentElement.firstElementChild as unknown as Element).latex).toBe("a \\\\ b")
  })
})
