import { describe, expect, it } from "vitest"
import { FONT_CATALOG, DEFAULT_FONT_FAMILY } from "../../document-export/src/fonts"
import {
  MIN_ACCENT_CONTRAST,
  SURFACES,
  THEME_FONT_LABELS,
  THEME_PRESETS,
  applyStylePatch,
  contrastRatio,
  resolveTheme,
  styleIssues,
  themeCssVariables,
} from "./theme"
import { PUBLISHING_SCHEMA } from "./schema"
import { applyNativeDocumentOperations, generateNativeDocumentOperation } from "./operations"

describe("themes", () => {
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

  it("reads legacy fontFamily and accentColor as overrides", () => {
    const theme = resolveTheme({ fontFamily: "Lora", accentColor: "#059669" })
    expect(theme.bodyFamily).toBe("Lora")
    expect(theme.headingFamily).toBe("Lora")
    expect(theme.accent).toBe("#059669")
    expect(theme.heading).toBe("#059669")
  })

  it("rejects unknown tokens, raw CSS and unreadable accents with fixable messages", () => {
    expect(styleIssues("glitter", undefined)[0].message).toMatch(/Use one of: classic/)
    expect(styleIssues(undefined, { css: "body{color:red}" })[0].message).toMatch(/no raw CSS/)
    expect(styleIssues(undefined, { corners: "pill" })[0].message).toMatch(/square, soft, round/)
    expect(styleIssues(undefined, { bodyFont: "playfair-display" })[0].message).toMatch(/headingFont only/)
    expect(styleIssues("midnight", { accent: "#1e3a8a" })[0].message).toMatch(/too faint.*lighter/)
    expect(styleIssues(undefined, { accent: "#ffff00" })[0].message).toMatch(/darker/)
    expect(styleIssues("midnight", { accent: "#7dd3fc", corners: "square" })).toEqual([])
  })

  it("falls back to a readable accent when a surface switch would hide it", () => {
    const theme = resolveTheme({ style: { accent: "#1e3a8a", surface: "charcoal" } })
    expect(contrastRatio(theme.accent, theme.bg)).toBeGreaterThanOrEqual(MIN_ACCENT_CONTRAST)
  })

  it("switching theme drops earlier overrides; style merges token by token", () => {
    const start = { fontSize: 11, fontFamily: "Lora", accentColor: "#059669", style: { corners: "round" } }
    expect(applyStylePatch(start, { theme: "midnight" })).toEqual({ fontSize: 11, theme: "midnight" })
    const merged = applyStylePatch({ theme: "modern", style: { corners: "square" } }, { style: { spacing: "airy" } })
    expect(merged.style).toEqual({ corners: "square", spacing: "airy" })
    const removed = applyStylePatch(merged, { style: { corners: null, spacing: "normal" } })
    expect(removed.style).toBeUndefined() // spacing normal is modern's own value
    expect(applyStylePatch({ theme: "modern" }, { theme: "classic" })).toEqual({})
  })

  it("exposes CSS variables for print, editor and charts", () => {
    const vars = themeCssVariables(resolveTheme({ theme: "nocturne" }))
    for (const name of ["--ul-bg", "--ul-ink", "--ul-accent", "--ul-font", "--ul-heading-font", "--ul-radius", "--ul-chart-1", "--ul-chart-6", "--ul-h1"]) {
      expect(vars[name], name).toBeTruthy()
    }
    expect(Object.values(vars).join(" ")).not.toMatch(/[;{}<>]/)
  })

  it("is part of the publishing schema and the publishing operations", () => {
    expect(PUBLISHING_SCHEMA.safeParse({ theme: "editorial", style: { corners: "round" } }).success).toBe(true)
    expect(PUBLISHING_SCHEMA.safeParse({ style: { color: "red" } }).success).toBe(false)
    const state = { title: "T", content: [], publishing: {}, variables: [] }
    const bad = generateNativeDocumentOperation("setPublishing", { publishing: { theme: "midnight", style: { accent: "#000000" } } }, state as never)
    expect(bad.success).toBe(false)
    if (!bad.success) expect(bad.error).toMatch(/too faint/)
    const applied = applyNativeDocumentOperations(state as never, [{ name: "setPublishing", args: { publishing: { theme: "midnight" } } }])
    expect(applied.success && (applied.state.publishing as { theme?: string }).theme).toBe("midnight")
  })
})
