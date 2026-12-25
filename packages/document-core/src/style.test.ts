import { describe, expect, it } from "vitest"
import {
  applyStyleValues,
  DEFAULT_STYLE_LAYOUT,
  styleValuesOf,
} from "./style"
import { PUBLISHING_SCHEMA } from "./schema"

describe("styles", () => {
  it("reads an unstyled document as Classic with the article layout", () => {
    const values = styleValuesOf({})
    expect(values.base).toBe("classic")
    expect(values.layout).toEqual(DEFAULT_STYLE_LAYOUT)
  })

  it("applies the look and leaves the page layout and the document's own fields alone", () => {
    const humanities = styleValuesOf({ theme: "humanities", fontSize: 12 })
    const before = { paperSize: "us-letter", columns: 2, margin: "compact", headingNumbering: "1.1", justify: true, footerText: "Draft", theme: "memo", style: { accent: "#e11d48" }, watermark: "X" }
    const after = applyStyleValues(before, humanities, { id: "builtin:humanities", name: "Humanities" })
    expect(after).toMatchObject({ paperSize: "us-letter", columns: 2, margin: "compact", headingNumbering: "1.1", justify: true, footerText: "Draft", watermark: "X", theme: "humanities", fontSize: 12 })
    expect(after).not.toHaveProperty("style")
    expect(PUBLISHING_SCHEMA.safeParse(after).success).toBe(true)
    expect(styleValuesOf(after)).toEqual(humanities)
  })

  it("stores Classic as no theme and no token overrides", () => {
    const classic = styleValuesOf({})
    const after = applyStyleValues({ theme: "memo", style: { accent: "#7c3aed" } }, classic, null)
    expect(after).not.toHaveProperty("theme")
    expect(after).not.toHaveProperty("style")
  })

})
