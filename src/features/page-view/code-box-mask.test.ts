import { describe, expect, it } from "vitest"
import { gapMask, maskCodeBox, unmaskCodeBox } from "./code-box-mask"

describe("code box mask", () => {
  it("leaves the paper visible and hides the gap opened between two pages", () => {
    // A 300px gap opened 200px into the block, which starts 0px above the box.
    expect(gapMask([{ offset: 200, size: 300 }], 0)).toBe("linear-gradient(to bottom, #000 0, #000 200px, transparent 200px, transparent 500px, #000 500px)")
  })

  it("moves later gaps down by the ones before them", () => {
    expect(gapMask([{ offset: 100, size: 50 }, { offset: 400, size: 60 }], 10)).toContain("transparent 460px")
  })

  it("masks the pre that draws a code block's box, and only that", () => {
    const inner = document.createElement("div")
    inner.innerHTML = '<pre><code><div class="slate-code_line">a</div></code></pre>'
    maskCodeBox(inner, [{ offset: 20, size: 40 }], 1)
    const pre = inner.querySelector("pre")!
    expect(pre.style.maskImage).toContain("transparent")
    unmaskCodeBox(inner)
    expect(pre.style.maskImage).toBe("")
  })

  it("leaves a block without code lines alone", () => {
    const inner = document.createElement("div")
    inner.innerHTML = "<pre>text</pre>"
    maskCodeBox(inner, [{ offset: 20, size: 40 }], 1)
    expect(inner.querySelector("pre")!.style.maskImage).toBe("")
  })
})
