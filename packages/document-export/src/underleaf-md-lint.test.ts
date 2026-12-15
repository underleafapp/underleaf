import { describe, expect, it } from "vitest"
import { lintMarkdownSource } from "./underleaf-md-lint"

describe("lintMarkdownSource", () => {
  it("names a code fence that is never closed", () => {
    const [found] = lintMarkdownSource("Intro.\n\n```python\nx = 1\n\n## Swallowed")
    expect(found).toMatchObject({ code: "markdown-fence-unclosed", severity: "warning" })
    expect(found!.message).toContain("line 3")
  })

  it("names a div that is never closed, and not one that is", () => {
    expect(lintMarkdownSource("::: {.lemma}\nA lemma.\n\nMore.").map((d) => d.code)).toEqual(["markdown-div-unclosed"])
    expect(lintMarkdownSource("::: {.lemma}\nA lemma.\n:::\n\n```js\nx\n```\n")).toEqual([])
  })
})
