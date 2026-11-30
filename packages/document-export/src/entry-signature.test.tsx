import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { ENTRY_NODE_DATA_SCHEMA, entrySigners, safeSignatureImage } from "@underleaf/document-core/entry"
import { EntryPreview } from "./entry-element-static"

const PNG = "data:image/png;base64,iVBORw0KGgo="

describe("signature images", () => {
  it("accepts only image data URLs", () => {
    expect(safeSignatureImage(PNG)).toBe(PNG)
    expect(safeSignatureImage("https://example.com/sig.png")).toBeUndefined()
    expect(safeSignatureImage("data:text/html;base64,PGI+")).toBeUndefined()
    expect(ENTRY_NODE_DATA_SCHEMA.safeParse({ kind: "signature", signers: [{ name: "Jane", image: PNG }] }).success).toBe(true)
    expect(ENTRY_NODE_DATA_SCHEMA.safeParse({ kind: "signature", signers: [{ name: "Jane", image: "https://example.com/sig.png" }] }).success).toBe(false)
  })

  it("keeps a signer who has only an image", () => {
    expect(entrySigners({ signers: [{ image: PNG }, { name: " " }, { name: "Jane", role: "CEO", image: "javascript:x" }] }))
      .toEqual([{ name: "", role: "", image: PNG }, { name: "Jane", role: "CEO" }])
  })

  it("prints the image above the signer's line", () => {
    const html = renderToStaticMarkup(<EntryPreview entry={{ kind: "signature", signers: [{ name: "Jane Doe", role: "CEO", image: PNG }, { name: "John Smith" }] }} />)
    expect(html.match(/<img /g)).toHaveLength(1)
    expect(html).toContain(`src="${PNG}"`)
    expect(html.indexOf("<img")).toBeLessThan(html.indexOf("Jane Doe"))
    expect(html).toContain("John Smith")
  })
})
