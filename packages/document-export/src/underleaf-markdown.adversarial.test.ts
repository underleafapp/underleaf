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
  it("keeps a ref whose target does not exist as an exact fence instead of reading it back as a citation", () => {
    const text = (value: string) => ({ text: value })
    const content = [
      { id: "ok", type: "h2", children: [text("Target")] },
      { id: "broken", type: "p", children: [text("see "), { type: "ref", target: "missing-id", children: [text("")] }, text(".")] },
      { id: "numbered", type: "p", children: [text("see "), { type: "ref", target: "missing-too", form: "number", children: [text("")] }, text(".")] },
      { id: "good", type: "p", children: [text("see "), { type: "ref", target: "ok", children: [text("")] }, text(".")] },
    ]
    const blocks = codec.serializeBlocks(content, { documentIds: ["ok", "broken", "numbered", "good"] })
    expect(blocks.map((block) => block.fenced)).toEqual([false, true, true, false])
    const back = codec.parse(codec.serialize(content, { documentIds: ["ok", "broken", "numbered", "good"] })).content as unknown as Array<Record<string, unknown>>
    expect(JSON.stringify(back[1]!.children)).toContain('"type":"ref","target":"missing-id"')
    expect(JSON.stringify(back[1]!.children)).not.toContain('"type":"cite"')
  })

  it("rejects over-long IDs and tolerates prototype-looking ones", () => {
    const long = "a".repeat(300)
    const written = codec.parse(`Para {#${long}}`).content as unknown as Array<{ id: string; children: Array<{ text: string }> }>
    expect(written[0]!.id).not.toBe(long)
    expect(written[0]!.children[0]!.text).toContain("{#aaaa")
    const fence = codec.parse("```underleaf\n" + JSON.stringify({ id: long, type: "p", children: [{ text: "x" }] }) + "\n```")
    expect(fence.diagnostics[0]).toMatchObject({ code: "markdown-fence-invalid" })
    expect(JSON.stringify(fence.content)).not.toContain(`"id":"${long}"`)

    const proto = codec.parse("One {#__proto__}\n\nTwo {#constructor}\n\nSee @__proto__").content as unknown as Array<{ id: string }>
    expect(proto.map((node) => node.id).slice(0, 2)).toEqual(["__proto__", "constructor"])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it("never lets an underleaf fence carry document-level fields or reuse IDs already in the document", () => {
    const fence = "```underleaf\n" + JSON.stringify({ type: "table", title: "x", publishing: { margin: "none" }, children: [{ type: "tr", id: "existing", children: [] }] }) + "\n```"
    const reported = codec.parse(fence, { existingIds: ["existing"] })
    expect(reported.idConflicts).toEqual(["existing"])
    const pasted = codec.pasteMarkdown(fence, ["existing"], { explicit: true })!
    expect(JSON.stringify(pasted.nodes)).not.toContain('"id":"existing"')
    expect(Array.isArray(pasted.nodes)).toBe(true)
  })

})
