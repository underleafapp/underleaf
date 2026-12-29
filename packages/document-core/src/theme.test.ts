import { describe, expect, it } from "vitest"
import { FONT_CATALOG, DEFAULT_FONT_FAMILY } from "../../document-export/src/fonts"
import {
  MIN_ACCENT_CONTRAST,
  SURFACES,
  THEME_FONT_LABELS,
  THEME_PRESETS,
  contrastRatio,
  newDocumentPublishing,
  resolveTheme,
  themeCssVariables,
} from "./theme"
import { PUBLISHING_SCHEMA } from "./schema"

describe("themes", () => {
  it("starts drafts with independent, valid publishing settings", () => {
    const first = newDocumentPublishing()
    expect(PUBLISHING_SCHEMA.parse(first)).toMatchObject(first)
    expect(resolveTheme(first)).toMatchObject({ bodyFamily: "Lora", headingFamily: "Lora" })
    first.style.headingStyle = "bar"
    expect(newDocumentPublishing().style.headingStyle).toBe("plain")
  })

  it("names only bundled fonts", () => {
    for (const [id, family] of Object.entries(THEME_FONT_LABELS)) {
      if (id === "latin-modern") expect(family).toBe(DEFAULT_FONT_FAMILY)
      else expect(FONT_CATALOG.find((font) => font.id === id)?.family).toBe(family)
    }
  })

  it("keeps every preset readable: accent, ink and chart colors contrast with the surface", () => {
    for (const preset of THEME_PRESETS) {
      const surface = SURFACES[preset.tokens.surface]
      expect(contrastRatio(preset.tokens.accent, surface.bg), preset.id).toBeGreaterThanOrEqual(MIN_ACCENT_CONTRAST)
      expect(contrastRatio(surface.ink, surface.bg), preset.id).toBeGreaterThanOrEqual(10)
      expect(contrastRatio(surface.muted, surface.bg), preset.id).toBeGreaterThanOrEqual(4.5)
      const theme = resolveTheme({ theme: preset.id })
      expect(theme.chart).toHaveLength(6)
      expect(new Set(theme.chart).size, preset.id).toBe(6)
      expect(theme.accent).toBe(preset.tokens.accent)
    }
  })

  it("defaults to classic, which matches the pre-theme look", () => {
    const theme = resolveTheme({})
    expect(theme.id).toBe("classic")
    expect(theme.bodyFamily).toBe(DEFAULT_FONT_FAMILY)
    expect(theme.bg).toBe("#ffffff")
    expect(theme.heading).toBe(theme.ink)
  })

  it("ignores fields that are not theme or style", () => {
    const theme = resolveTheme({ fontFamily: "Lora", accentColor: "#059669" } as never)
    expect(theme.bodyFamily).toBe(DEFAULT_FONT_FAMILY)
    expect(theme.accent).toBe("#1d4ed8")
  })

  it("falls back to a readable accent when a surface switch would hide it", () => {
    const theme = resolveTheme({ style: { accent: "#1e3a8a", surface: "charcoal" } })
    expect(contrastRatio(theme.accent, theme.bg)).toBeGreaterThanOrEqual(MIN_ACCENT_CONTRAST)
  })

  it("exposes CSS variables for print, editor and charts", () => {
    const vars = themeCssVariables(resolveTheme({ theme: "editorial", style: { surface: "charcoal", accent: "#fbbf24" } }))
    for (const name of ["--ul-bg", "--ul-ink", "--ul-accent", "--ul-font", "--ul-heading-font", "--ul-radius", "--ul-chart-1", "--ul-chart-6", "--ul-h1"]) {
      expect(vars[name], name).toBeTruthy()
    }
    expect(Object.values(vars).join(" ")).not.toMatch(/[;{}<>]/)
  })

  it("is part of the publishing schema", () => {
    expect(PUBLISHING_SCHEMA.safeParse({ theme: "editorial", style: { corners: "round" } }).success).toBe(true)
    expect(PUBLISHING_SCHEMA.safeParse({ style: { color: "red" } }).success).toBe(false)
  })
})
