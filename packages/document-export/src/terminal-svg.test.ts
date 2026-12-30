import { describe, expect, it } from "vitest"
import { renderTerminalSvg } from "./terminal-svg"

const E = "\x1b"

describe("renderTerminalSvg", () => {
  it("draws a window with the title and three buttons", () => {
    const { svg, width, height } = renderTerminalSvg({ source: "$ ls", title: "zsh" })
    expect(svg).toContain("<circle")
    expect(svg).toContain(">zsh</text>")
    expect(width).toBe(80 * 8 + 32)
    expect(height).toBe(36 + 28 + 20)
  })

  it("tells the prompt and command from the output", () => {
    const { svg } = renderTerminalSvg({ source: "$ echo hi\nhi" })
    expect(svg).toContain('font-weight="700" xml:space="preserve">$</text>')
    expect(svg).toContain('fill="#f0f3f6"')
    expect(svg).toContain(">hi</text>")
  })

  it("keeps ANSI colors and drops other escapes", () => {
    const { svg } = renderTerminalSvg({ source: `${E}[31mred${E}[0m ${E}[2Jplain` })
    expect(svg).toContain('fill="#e5534b"')
    expect(svg).not.toContain(E)
  })

  it("reads escapes written out as text", () => {
    expect(renderTerminalSvg({ source: "\\x1b[32mok\\x1b[0m" }).svg).toContain('fill="#57ab5a"')
  })

  it("escapes markup in the text", () => {
    const { svg } = renderTerminalSvg({ source: "<b> & \"q\"" })
    expect(svg).toContain("&lt;b&gt; &amp; &quot;q&quot;")
  })

  it("grows wider than 80 columns for long lines and has no bar without a frame", () => {
    const wide = renderTerminalSvg({ source: "x".repeat(100), chrome: "none" })
    expect(wide.width).toBe(100 * 8 + 32)
    expect(wide.height).toBe(28 + 20)
    expect(wide.svg).not.toContain("<circle")
  })

  it("takes the light theme", () => {
    expect(renderTerminalSvg({ source: "a", theme: "light" }).svg).toContain("#fafafa")
  })

  it("keeps styles across progress updates and resets them in sequence", () => {
    const { svg } = renderTerminalSvg({ source: `${E}[31;1mprogress\rready\nstill ${E}[32;0mplain ${E}[38:2::90:120:150mcolor` })
    expect(svg).not.toContain("progress")
    expect(svg).toMatch(/fill="#e5534b"[^>]*font-weight="700"[^>]*>ready</)
    expect(svg).toMatch(/fill="#e5534b"[^>]*>still</)
    expect(svg).toMatch(/fill="#d1d7e0"[^>]*>plain</)
    expect(svg).toContain('fill="#5a7896"')
  })

  it("measures graphemes instead of counting combining marks and emoji parts", () => {
    const { width, svg } = renderTerminalSvg({ source: "x".repeat(78) + "e\u0301👩‍🔬Z" })
    expect(width).toBe(82 * 8 + 32)
    expect(svg).toContain("e\u0301👩‍🔬Z")
  })
})
