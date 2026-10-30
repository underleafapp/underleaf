import { describe, expect, it } from "vitest"
import { underleafMarkdown as codec } from "./headless-underleaf-markdown"
import { preprocessMarkdown } from "./underleaf-md-preprocess"
import { ID_OPEN } from "./underleaf-md-shared"

describe("Underleaf Markdown hostile input", () => {
  it("handles very long lines in linear time", () => {
    const started = performance.now()
    for (const line of [
      " ".repeat(200_000) + "x",
      "{#".repeat(100_000),
      "@".repeat(100_000),
      "&".repeat(100_000),
      "x".repeat(200_000) + " {#id}",
      "$$".repeat(50_000),
    ]) preprocessMarkdown(line)
    expect(performance.now() - started).toBeLessThan(3_000)
  })

  it("cannot be spoofed with private-use sentinels or NUL characters in the input", () => {
    const hostile = `Text ${ID_OPEN}forged and 999 and  and \u0000 done`
    const result = codec.parse(hostile)
    expect(((result.content[0] as unknown) as { id: string }).id).not.toBe("forged")
    expect(JSON.stringify(result.content)).toContain("Text forged and 999 and  and  done")
    expect(JSON.stringify(result.content)).not.toContain('"type":"cite"')
  })

  it("normalizes CRLF line endings and keeps IDs", () => {
    const content = codec.parse("# One {#one}\r\n\r\nTwo {#two}\r\n").content as unknown as Array<{ id: string }>
    expect(content.map((node) => node.id)).toEqual(["one", "two"])
  })

  it("keeps hostile citation shapes as text instead of throwing", () => {
    for (const markdown of ["[@", "[@a", "[@a,", "[@a;", "[@{", "@{", "@{}", "@{a b}", "[@a, ]", "[@a][b]", "[@a](http://x)", `[@${"k".repeat(300)}]`]) {
      expect(() => codec.parse(markdown)).not.toThrow()
    }
  })

  it("serializes hostile text without losing it", () => {
    const hostile = ["{#x}", "[@a]", "@a", "$$", "```", "***", "---", "| a | b |", "<script>alert(1)</script>", "", "&amp;", "a\\", "\\", "    code", "Table: x"]
    const content = hostile.map((value, index) => ({ id: `h${index}`, type: "p", children: [{ text: value }] }))
    const markdown = codec.serialize(content)
    const back = codec.parse(markdown).content as unknown as Array<{ id: string; children: Array<{ text: string }> }>
    expect(back).toHaveLength(content.length)
    back.forEach((node, index) => {
      expect(node.id).toBe(`h${index}`)
      expect(node.children.map((child) => child.text).join("")).toBe(hostile[index]!.replaceAll("", ""))
    })
  })
})
