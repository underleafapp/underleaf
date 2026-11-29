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
  typefaceOf,
} from "./style"
import { resolveTheme, SURFACES } from "./theme"
import { PUBLISHING_SCHEMA } from "./schema"

describe("styles", () => {
  it("offers only light, valid built-ins, each a different look; layout recipes are not offered", () => {
    expect(BUILT_IN_STYLES.map((style) => style.id)).toEqual([
      "builtin:classic", "builtin:humanities", "builtin:report", "builtin:memo", "builtin:spec", "builtin:editorial",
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

  it("applies the look and leaves the page layout and the document's own fields alone", () => {
    const humanities = builtInStyleById("humanities")!
    const before = { paperSize: "us-letter", columns: 2, margin: "compact", headingNumbering: "1.1", justify: true, footerText: "Draft", fontFamily: "Inter", accentColor: "#e11d48", theme: "midnight", watermark: "X" }
    const after = applyStyleValues(before, humanities.values, { id: humanities.id, name: humanities.name })
    expect(after).toMatchObject({ paperSize: "us-letter", columns: 2, margin: "compact", headingNumbering: "1.1", justify: true, footerText: "Draft", watermark: "X", theme: "humanities", fontSize: 12 })
    expect(after).not.toHaveProperty("fontFamily")
    expect(after).not.toHaveProperty("accentColor")
    expect(PUBLISHING_SCHEMA.safeParse(after).success).toBe(true)
    expect(styleDifferences(styleValuesOf(after), humanities.values)).toEqual([])
    expect(inferStyle(after)).toMatchObject({ style: { id: "builtin:humanities" }, known: true })
  })

  it("stores Classic as no theme and no token overrides", () => {
    const classic = builtInStyleById("classic")!
    const after = applyStyleValues({ theme: "memo", style: { accent: "#7c3aed" } }, classic.values, null)
    expect(after).not.toHaveProperty("theme")
    expect(after).not.toHaveProperty("style")
  })

  it("loads styles saved with page layout by older versions, dropping the layout", () => {
    const old = { ...builtInStyleById("memo")!.values, layout: { fontSize: 10.5, lineSpacing: 0.65, columns: 2, margin: "wide" } }
    const parsed = STYLE_VALUES_SCHEMA.parse(old)
    expect(parsed.layout).toEqual({ fontSize: 10.5, lineSpacing: 0.65 })
  })

  it("offers typeface pairings that cover every built-in style", () => {
    for (const style of BUILT_IN_STYLES) expect(typefaceOf(style.values.tokens)).toBeDefined()
  })

  it("counts changes from the style as modifications", () => {
    const memo = builtInStyleById("memo")!
    const applied = applyStyleValues({}, memo.values, { id: memo.id, name: memo.name })
    const changed = { ...applied, fontSize: 12, style: { ...(applied.style as object), accent: "#7c3aed" } }
    expect(styleDifferences(styleValuesOf(changed), memo.values).sort()).toEqual(["layout.fontSize", "tokens.accent"])
  })

  it("matches documents from before styles to the nearest built-in", () => {
    // The old conference page template on the default theme: Classic, with its layout as changes.
    const old = { columns: 2, fontSize: 10, margin: "compact", lineSpacing: 0.55, justify: true, headingNumbering: "1.1" }
    expect(inferStyle(old).style.id).toBe("builtin:classic")
    // A document that applied the retired Conference style still names it and renders as before.
    expect(inferStyle({ theme: "conference", columns: 2, styleRef: { id: "builtin:conference", name: "Conference" } })).toMatchObject({ style: { id: "builtin:conference" }, known: true })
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
