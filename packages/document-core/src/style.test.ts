import { describe, expect, it } from "vitest"
import {
  applyStyleValues,
  BUILT_IN_STYLES,
  builtInStyleById,
  DEFAULT_STYLE_LAYOUT,
  inferStyle,
  STYLE_VALUES_SCHEMA,
  styleDifferences,
  styleValuesOf,
} from "./style"
import { resolveTheme, SURFACES } from "./theme"
import { PUBLISHING_SCHEMA } from "./schema"

describe("styles", () => {
  it("offers only light, valid built-ins, each a different kind of document", () => {
    expect(BUILT_IN_STYLES.map((style) => style.id)).toEqual([
      "builtin:classic", "builtin:conference", "builtin:thesis", "builtin:manuscript", "builtin:humanities",
      "builtin:report", "builtin:memo", "builtin:spec", "builtin:editorial",
    ])
    for (const style of BUILT_IN_STYLES) {
      expect(STYLE_VALUES_SCHEMA.safeParse(style.values).success).toBe(true)
      expect(SURFACES[style.values.tokens.surface].dark).toBe(false)
    }
    // No two built-ins are the same style under another name.
    for (const [i, a] of BUILT_IN_STYLES.entries()) {
      for (const b of BUILT_IN_STYLES.slice(i + 1)) expect(styleDifferences(a.values, b.values).length).toBeGreaterThan(2)
    }
  })

  it("reads an unstyled document as Classic with the article layout", () => {
    const values = styleValuesOf({})
    expect(values.base).toBe("classic")
    expect(values.layout).toEqual(DEFAULT_STYLE_LAYOUT)
    expect(inferStyle({}).style.id).toBe("builtin:classic")
  })

  it("applies look and layout, keeps the document's own fields, and round trips", () => {
    const conference = builtInStyleById("conference")!
    const before = { paperSize: "us-letter", footerText: "Draft", fontFamily: "Inter", accentColor: "#e11d48", theme: "midnight", watermark: "X" }
    const after = applyStyleValues(before, conference.values, { id: conference.id, name: conference.name })
    expect(after).toMatchObject({ paperSize: "us-letter", footerText: "Draft", watermark: "X", theme: "conference", columns: 2, fontSize: 10, headingNumbering: "1.1" })
    expect(after).not.toHaveProperty("fontFamily")
    expect(after).not.toHaveProperty("accentColor")
    expect(PUBLISHING_SCHEMA.safeParse(after).success).toBe(true)
    expect(styleDifferences(styleValuesOf(after), conference.values)).toEqual([])
    expect(inferStyle(after)).toMatchObject({ style: { id: "builtin:conference" }, known: true })
  })

  it("stores unnumbered headings as an absent field and Classic as no theme", () => {
    const classic = builtInStyleById("classic")!
    const after = applyStyleValues({ theme: "thesis", headingNumbering: "1.1" }, classic.values, null)
    expect(after).not.toHaveProperty("theme")
    expect(after).not.toHaveProperty("headingNumbering")
    expect(after).not.toHaveProperty("style")
  })

  it("counts changes from the style as modifications", () => {
    const memo = builtInStyleById("memo")!
    const applied = applyStyleValues({}, memo.values, { id: memo.id, name: memo.name })
    const changed = { ...applied, fontSize: 12, style: { ...(applied.style as object), accent: "#7c3aed" } }
    expect(styleDifferences(styleValuesOf(changed), memo.values).sort()).toEqual(["layout.fontSize", "tokens.accent"])
  })

  it("matches documents from before styles to the nearest built-in", () => {
    // The old conference page template on the default theme.
    const old = { columns: 2, fontSize: 10, margin: "compact", lineSpacing: 0.55, justify: true, headingNumbering: "1.1" }
    expect(inferStyle(old).style.id).toBe("builtin:conference")
    // A retired dark theme stays itself and keeps rendering as it did.
    expect(inferStyle({ theme: "midnight" }).style.id).toBe("builtin:midnight")
    expect(resolveTheme({ theme: "midnight" }).dark).toBe(true)
  })

  it("keeps a style saved elsewhere by name, with the document's values standing in", () => {
    const result = inferStyle({ styleRef: { id: "user:lab", name: "Lab house style" }, fontSize: 12 })
    expect(result.known).toBe(false)
    expect(result.style.name).toBe("Lab house style")
    expect(result.style.values.layout.fontSize).toBe(12)
  })
})
