import { z } from "zod"
import { contrastRatio, expandHex, MIN_ACCENT_CONTRAST, mix } from "./color"

export { contrastRatio, MIN_ACCENT_CONTRAST }

/**
 * Document themes: the only way to style a document.
 *
 * A theme is a curated preset plus a small set of design tokens. Every token
 * is an enum or a catalog id, except the accent color, which is a hex value
 * that must stay readable on the page surface. There is no raw CSS: page
 * colors come from a fixed list of surfaces (two of them dark), fonts from
 * the bundled catalog, sizes and spacing from named steps. That keeps any
 * combination an agent or a person picks looking finished.
 *
 * Stored on the document as `publishing.theme` (a preset id) and
 * `publishing.style` (token overrides). The legacy `fontFamily` and
 * `accentColor` fields still work as overrides of `bodyFont` and `accent`.
 * `fontSize` and `lineSpacing` stay layout settings (page templates own them).
 *
 * `resolveTheme(publishing)` gives the full token set; the print stylesheet,
 * the editor and chart rendering all read it, so they agree.
 */

// ---------------------------------------------------------------------------
// Surfaces: page background and the text/rule colors that go with it.

export const SURFACES = {
  white: { label: "White", dark: false, bg: "#ffffff", ink: "#1b1b1b", muted: "#5c5f66", faint: "#8a8d93", rule: "#d7d8db", fill: "#f4f4f5", mark: "#fff3a3" },
  ivory: { label: "Ivory", dark: false, bg: "#fbf8f1", ink: "#24211c", muted: "#6b6457", faint: "#9a9284", rule: "#e2dacb", fill: "#f2ece0", mark: "#f8e7a1" },
  mist: { label: "Mist", dark: false, bg: "#f6f8fa", ink: "#1c2128", muted: "#57606a", faint: "#8c959f", rule: "#d0d7de", fill: "#e9edf1", mark: "#fdf0a6" },
  slate: { label: "Slate", dark: true, bg: "#1f2530", ink: "#e7eaf0", muted: "#a5aebd", faint: "#7b8596", rule: "#3a4253", fill: "#283041", mark: "#5a4d1c" },
  midnight: { label: "Midnight", dark: true, bg: "#0f172a", ink: "#e2e8f0", muted: "#94a3b8", faint: "#64748b", rule: "#2c3a52", fill: "#1a2540", mark: "#4f461a" },
  charcoal: { label: "Charcoal", dark: true, bg: "#18181b", ink: "#ececee", muted: "#a1a1aa", faint: "#71717a", rule: "#3a3a40", fill: "#232327", mark: "#4d4419" },
} as const
export type SurfaceId = keyof typeof SURFACES
export const SURFACE_IDS = Object.keys(SURFACES) as [SurfaceId, ...SurfaceId[]]

// ---------------------------------------------------------------------------
// Fonts. Ids match the bundled catalog (document-export/fonts.ts); a test
// checks they stay in sync. `latin-modern` is the built-in default face.

export const THEME_TEXT_FONTS = [
  "latin-modern", "source-serif-4", "lora", "eb-garamond", "playfair-display",
  "inter", "source-sans-3", "ibm-plex-sans",
] as const
export const THEME_MONO_FONTS = ["jetbrains-mono", "ibm-plex-mono", "source-code-pro"] as const
/** Display faces read well large but tire the eye in body text. */
const HEADING_ONLY_FONTS = new Set<string>(["playfair-display"])

export const THEME_FONT_LABELS: Readonly<Record<string, string>> = {
  "latin-modern": "Latin Modern Roman",
  "source-serif-4": "Source Serif 4",
  lora: "Lora",
  "eb-garamond": "EB Garamond",
  "playfair-display": "Playfair Display",
  inter: "Inter",
  "source-sans-3": "Source Sans 3",
  "ibm-plex-sans": "IBM Plex Sans",
  "jetbrains-mono": "JetBrains Mono",
  "ibm-plex-mono": "IBM Plex Mono",
  "source-code-pro": "Source Code Pro",
}
const SERIF_FONTS = new Set<string>(["latin-modern", "source-serif-4", "lora", "eb-garamond", "playfair-display"])

/** Heading size ratios (h1..h6 in em of the body size). */
export const TYPE_SCALES = {
  compact: [1.4, 1.2, 1.08, 1, 1, 0.92],
  standard: [1.55, 1.28, 1.1, 1, 1, 0.92],
  expressive: [2.05, 1.5, 1.2, 1.04, 1, 0.92],
} as const
/** Paragraph gap in em, and how much space headings take above them. */
export const SPACINGS = {
  tight: { paragraph: 0.45, heading: 1.1 },
  normal: { paragraph: 0.62, heading: 1.35 },
  airy: { paragraph: 0.85, heading: 1.7 },
} as const
/** Corner radius in pt, used by code, callouts, images and charts. */
export const CORNERS = { square: 0, soft: 3, round: 7 } as const

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

export const STYLE_TOKENS_SCHEMA = z.object({
  /** Page background and the text colors that go with it. `slate`, `midnight` and `charcoal` are dark. */
  surface: z.enum(SURFACE_IDS),
  /** Links, heading accents, table header rules, the first chart color. Hex; must contrast with the surface. */
  accent: z.string().trim().regex(HEX, "accent must be a hex color like #1d4ed8"),
  bodyFont: z.enum(THEME_TEXT_FONTS).refine((id) => !HEADING_ONLY_FONTS.has(id), "playfair-display is a display face: use it as headingFont only"),
  headingFont: z.enum(THEME_TEXT_FONTS),
  monoFont: z.enum(THEME_MONO_FONTS),
  /** How much bigger headings are than body text. */
  typeScale: z.enum(["compact", "standard", "expressive"]),
  headingWeight: z.enum(["regular", "bold"]),
  /** `accent` colors h1–h3 with the accent. */
  headingColor: z.enum(["ink", "accent"]),
  /** `rule` draws a hairline under h1/h2; `bar` puts a short accent bar before h2. */
  headingStyle: z.enum(["plain", "rule", "bar"]),
  spacing: z.enum(["tight", "normal", "airy"]),
  corners: z.enum(["square", "soft", "round"]),
  tableStyle: z.enum(["minimal", "lined", "striped", "grid"]),
  /** `indented` sets paragraphs apart with a first-line indent instead of a gap, as books and humanities papers do. */
  paragraphStyle: z.enum(["spaced", "indented"]),
  /** `small-caps` sets h1–h3 in small capitals. */
  headingCase: z.enum(["normal", "small-caps"]),
}).strict()
export type StyleTokens = z.infer<typeof STYLE_TOKENS_SCHEMA>
export type StyleTokenName = keyof StyleTokens
export const STYLE_TOKEN_NAMES = Object.keys(STYLE_TOKENS_SCHEMA.shape) as StyleTokenName[]

/** Where a document's style came from (style.ts): `builtin:<id>` or `user:<id>`, with its name and revision then. */
export const STYLE_REF_SCHEMA = z.object({
  id: z.string().trim().min(1).max(200),
  name: z.string().trim().min(1).max(200),
  revision: z.string().max(200).optional(),
}).strict()
export type StyleRef = z.infer<typeof STYLE_REF_SCHEMA>

/** Overrides as stored: any subset, each value checked. */
export const STYLE_OVERRIDES_SCHEMA = STYLE_TOKENS_SCHEMA.partial().strict()
export type StyleOverrides = z.infer<typeof STYLE_OVERRIDES_SCHEMA>

// ---------------------------------------------------------------------------
// Presets.

export interface ThemePreset {
  id: string
  label: string
  description: string
  /** Kept so older documents render as they did; not offered in the style gallery or the agent guide. */
  legacy?: boolean
  tokens: StyleTokens
  /** Six chart colors that sit well on the surface; the accent replaces the first when overridden. */
  chart: readonly [string, string, string, string, string, string]
}

export const THEME_PRESETS = [
  {
    id: "classic", label: "Classic", description: "Latin Modern on white, the LaTeX look. The default.",
    tokens: { surface: "white", accent: "#1d4ed8", bodyFont: "latin-modern", headingFont: "latin-modern", monoFont: "jetbrains-mono", typeScale: "standard", headingWeight: "bold", headingColor: "ink", headingStyle: "plain", spacing: "normal", corners: "soft", tableStyle: "minimal", paragraphStyle: "spaced", headingCase: "normal" },
    chart: ["#1d4ed8", "#0f766e", "#c2410c", "#7c3aed", "#be123c", "#4d7c0f"],
  },
  {
    id: "conference", legacy: true, label: "Conference", description: "The Classic look in two columns at 10pt, justified, with numbered sections. Conference and journal papers.",
    tokens: { surface: "white", accent: "#1d4ed8", bodyFont: "latin-modern", headingFont: "latin-modern", monoFont: "jetbrains-mono", typeScale: "standard", headingWeight: "bold", headingColor: "ink", headingStyle: "plain", spacing: "normal", corners: "soft", tableStyle: "minimal", paragraphStyle: "spaced", headingCase: "normal" },
    chart: ["#1d4ed8", "#0f766e", "#c2410c", "#7c3aed", "#be123c", "#4d7c0f"],
  },
  {
    id: "thesis", legacy: true, label: "Thesis", description: "Source Serif at 12pt, wide margins, numbered chapters that each start a page.",
    tokens: { surface: "white", accent: "#1e3a8a", bodyFont: "source-serif-4", headingFont: "source-serif-4", monoFont: "source-code-pro", typeScale: "expressive", headingWeight: "bold", headingColor: "ink", headingStyle: "plain", spacing: "normal", corners: "square", tableStyle: "lined", paragraphStyle: "indented", headingCase: "normal" },
    chart: ["#1e3a8a", "#0f766e", "#b45309", "#6d28d9", "#be123c", "#4d7c0f"],
  },
  {
    id: "manuscript", legacy: true, label: "Manuscript", description: "Double-spaced 12pt with indented paragraphs and no decoration. Submissions and drafts for review.",
    tokens: { surface: "white", accent: "#1b1b1b", bodyFont: "latin-modern", headingFont: "latin-modern", monoFont: "source-code-pro", typeScale: "compact", headingWeight: "bold", headingColor: "ink", headingStyle: "plain", spacing: "tight", corners: "square", tableStyle: "minimal", paragraphStyle: "indented", headingCase: "normal" },
    chart: ["#1b1b1b", "#52525b", "#1d4ed8", "#a1a1aa", "#b45309", "#0f766e"],
  },
  {
    id: "humanities", label: "Humanities", description: "EB Garamond, small-capital headings in oxblood, indented paragraphs. Essays, history, literature.",
    tokens: { surface: "white", accent: "#7f1d1d", bodyFont: "eb-garamond", headingFont: "eb-garamond", monoFont: "source-code-pro", typeScale: "standard", headingWeight: "regular", headingColor: "accent", headingStyle: "plain", spacing: "normal", corners: "square", tableStyle: "lined", paragraphStyle: "indented", headingCase: "small-caps" },
    chart: ["#7f1d1d", "#1e3a5f", "#4d6b2f", "#a16207", "#5b3a7a", "#6b6157"],
  },
  {
    id: "report", label: "Report", description: "Source Serif text under Inter headings, numbered sections, a rule under each chapter.",
    tokens: { surface: "white", accent: "#1e40af", bodyFont: "source-serif-4", headingFont: "inter", monoFont: "jetbrains-mono", typeScale: "standard", headingWeight: "bold", headingColor: "ink", headingStyle: "rule", spacing: "normal", corners: "soft", tableStyle: "lined", paragraphStyle: "spaced", headingCase: "normal" },
    chart: ["#1e40af", "#0f766e", "#c2410c", "#7c3aed", "#be123c", "#4d7c0f"],
  },
  {
    id: "memo", label: "Memo", description: "Inter throughout, compact headings, striped tables. Proposals, notes and product docs.",
    tokens: { surface: "white", accent: "#2563eb", bodyFont: "inter", headingFont: "inter", monoFont: "jetbrains-mono", typeScale: "compact", headingWeight: "bold", headingColor: "ink", headingStyle: "plain", spacing: "normal", corners: "round", tableStyle: "striped", paragraphStyle: "spaced", headingCase: "normal" },
    chart: ["#2563eb", "#14b8a6", "#f59e0b", "#8b5cf6", "#ec4899", "#64748b"],
  },
  {
    id: "spec", label: "Spec", description: "IBM Plex, three-level numbering, gridded tables. Specifications, runbooks and API docs.",
    tokens: { surface: "white", accent: "#0f766e", bodyFont: "ibm-plex-sans", headingFont: "ibm-plex-sans", monoFont: "ibm-plex-mono", typeScale: "standard", headingWeight: "bold", headingColor: "ink", headingStyle: "bar", spacing: "tight", corners: "soft", tableStyle: "grid", paragraphStyle: "spaced", headingCase: "normal" },
    chart: ["#0f766e", "#2563eb", "#d97706", "#7c3aed", "#dc2626", "#475569"],
  },
  {
    id: "editorial", label: "Editorial", description: "Playfair headings over Source Serif on ivory. Essays and reports.",
    tokens: { surface: "ivory", accent: "#9a3412", bodyFont: "source-serif-4", headingFont: "playfair-display", monoFont: "ibm-plex-mono", typeScale: "expressive", headingWeight: "bold", headingColor: "ink", headingStyle: "rule", spacing: "airy", corners: "square", tableStyle: "lined", paragraphStyle: "spaced", headingCase: "normal" },
    chart: ["#9a3412", "#3f6212", "#1e3a8a", "#a16207", "#6b21a8", "#57534e"],
  },
  {
    id: "modern", legacy: true, label: "Modern", description: "Inter, bold large headings, rounded corners. Product docs and proposals.",
    tokens: { surface: "white", accent: "#2563eb", bodyFont: "inter", headingFont: "inter", monoFont: "jetbrains-mono", typeScale: "expressive", headingWeight: "bold", headingColor: "ink", headingStyle: "plain", spacing: "normal", corners: "round", tableStyle: "striped", paragraphStyle: "spaced", headingCase: "normal" },
    chart: ["#2563eb", "#14b8a6", "#f59e0b", "#8b5cf6", "#ec4899", "#64748b"],
  },
  {
    id: "minimal", legacy: true, label: "Minimal", description: "Source Sans, quiet gray accent, compact headings.",
    tokens: { surface: "white", accent: "#3f3f46", bodyFont: "source-sans-3", headingFont: "source-sans-3", monoFont: "source-code-pro", typeScale: "compact", headingWeight: "bold", headingColor: "ink", headingStyle: "plain", spacing: "normal", corners: "soft", tableStyle: "minimal", paragraphStyle: "spaced", headingCase: "normal" },
    chart: ["#3f3f46", "#71717a", "#0d9488", "#a1a1aa", "#2563eb", "#d4d4d8"],
  },
  {
    id: "technical", legacy: true, label: "Technical", description: "IBM Plex on a cool gray page, gridded tables. Specs and runbooks.",
    tokens: { surface: "mist", accent: "#0f766e", bodyFont: "ibm-plex-sans", headingFont: "ibm-plex-sans", monoFont: "ibm-plex-mono", typeScale: "standard", headingWeight: "bold", headingColor: "ink", headingStyle: "bar", spacing: "tight", corners: "soft", tableStyle: "grid", paragraphStyle: "spaced", headingCase: "normal" },
    chart: ["#0f766e", "#2563eb", "#d97706", "#7c3aed", "#dc2626", "#475569"],
  },
  {
    id: "scholarly", legacy: true, label: "Scholarly", description: "EB Garamond, oxblood accent, square corners. Humanities papers.",
    tokens: { surface: "white", accent: "#7f1d1d", bodyFont: "eb-garamond", headingFont: "eb-garamond", monoFont: "source-code-pro", typeScale: "standard", headingWeight: "regular", headingColor: "accent", headingStyle: "plain", spacing: "normal", corners: "square", tableStyle: "lined", paragraphStyle: "spaced", headingCase: "normal" },
    chart: ["#7f1d1d", "#1e3a5f", "#4d6b2f", "#a16207", "#5b3a7a", "#6b6157"],
  },
  {
    id: "midnight", legacy: true, label: "Midnight", description: "Dark navy page, Inter, sky accent. Decks and screen-first docs.",
    tokens: { surface: "midnight", accent: "#38bdf8", bodyFont: "inter", headingFont: "inter", monoFont: "jetbrains-mono", typeScale: "expressive", headingWeight: "bold", headingColor: "ink", headingStyle: "plain", spacing: "normal", corners: "round", tableStyle: "striped", paragraphStyle: "spaced", headingCase: "normal" },
    chart: ["#38bdf8", "#34d399", "#fbbf24", "#a78bfa", "#f472b6", "#94a3b8"],
  },
  {
    id: "nocturne", legacy: true, label: "Nocturne", description: "Charcoal page, Lora with Playfair headings, amber accent.",
    tokens: { surface: "charcoal", accent: "#fbbf24", bodyFont: "lora", headingFont: "playfair-display", monoFont: "ibm-plex-mono", typeScale: "standard", headingWeight: "bold", headingColor: "ink", headingStyle: "rule", spacing: "airy", corners: "soft", tableStyle: "lined", paragraphStyle: "spaced", headingCase: "normal" },
    chart: ["#fbbf24", "#60a5fa", "#4ade80", "#f87171", "#c084fc", "#a1a1aa"],
  },
] as const satisfies readonly ThemePreset[]

export type ThemeId = (typeof THEME_PRESETS)[number]["id"]
export const THEME_IDS = THEME_PRESETS.map((preset) => preset.id) as [ThemeId, ...ThemeId[]]
/** The presets offered to people and agents; legacy ones only keep older documents rendering as before. */
export const CURRENT_THEME_PRESETS: readonly ThemePreset[] = THEME_PRESETS.filter((preset) => !("legacy" in preset && preset.legacy))
export const CURRENT_THEME_IDS = CURRENT_THEME_PRESETS.map((preset) => preset.id) as ThemeId[]
export const DEFAULT_THEME_ID: ThemeId = "classic"
export const THEME_ID_SCHEMA = z.enum(THEME_IDS)

export function themePreset(id: unknown): ThemePreset {
  return THEME_PRESETS.find((preset) => preset.id === id) ?? THEME_PRESETS[0]
}

// ---------------------------------------------------------------------------
// Validation of stored and requested values.

export interface StyleIssue {
  token: string
  message: string
}

/** Every reason a theme/style request is not allowed, phrased for an agent to fix. */
export function styleIssues(theme: unknown, style: unknown): StyleIssue[] {
  const issues: StyleIssue[] = []
  if (theme !== undefined && theme !== null && !THEME_ID_SCHEMA.safeParse(theme).success) {
    issues.push({ token: "theme", message: `Unknown theme ${JSON.stringify(theme)}. Use one of: ${CURRENT_THEME_IDS.join(", ")}.` })
  }
  if (style === undefined || style === null) return issues
  if (typeof style !== "object" || Array.isArray(style)) {
    issues.push({ token: "style", message: "style must be an object of design tokens." })
    return issues
  }
  for (const [token, value] of Object.entries(style as Record<string, unknown>)) {
    if (value === null) continue // null removes an override
    if (!(token in STYLE_TOKENS_SCHEMA.shape)) {
      issues.push({ token, message: `Unknown style token "${token}". Allowed: ${STYLE_TOKEN_NAMES.join(", ")}. There is no raw CSS.` })
      continue
    }
    const parsed = STYLE_TOKENS_SCHEMA.shape[token as StyleTokenName].safeParse(value)
    if (!parsed.success) {
      const allowed = tokenOptions(token as StyleTokenName)
      issues.push({ token, message: `${parsed.error.issues[0]?.message ?? "Invalid value"}${allowed ? ` (allowed: ${allowed.join(", ")})` : ""}.` })
    }
  }
  if (issues.length > 0) return issues
  // Accent contrast is checked against the surface it will sit on.
  const overrides = style as StyleOverrides
  const preset = themePreset(theme ?? DEFAULT_THEME_ID)
  const surface = SURFACES[overrides.surface ?? preset.tokens.surface]
  if (overrides.accent || overrides.surface) {
    const accent = overrides.accent ?? preset.tokens.accent
    const ratio = contrastRatio(accent, surface.bg)
    if (ratio < MIN_ACCENT_CONTRAST && overrides.accent) {
      issues.push({ token: "accent", message: `Accent ${accent} is too faint on the ${overrides.surface ?? preset.tokens.surface} surface (contrast ${ratio.toFixed(1)}:1, needs ${MIN_ACCENT_CONTRAST}:1). Pick a ${surface.dark ? "lighter" : "darker"} color.` })
    }
  }
  return issues
}

/** The allowed values of an enum token, for help text and error messages. */
export function tokenOptions(token: StyleTokenName): readonly string[] | undefined {
  const schema = STYLE_TOKENS_SCHEMA.shape[token] as unknown as { options?: readonly string[]; _def?: { innerType?: { options?: readonly string[] } }; def?: { in?: { options?: readonly string[] } } }
  if (token === "bodyFont") return THEME_TEXT_FONTS.filter((id) => !HEADING_ONLY_FONTS.has(id))
  return schema.options ?? schema.def?.in?.options ?? schema._def?.innerType?.options
}

/** Overrides with invalid entries dropped: what a renderer may trust from stored data. */
export function sanitizeStyleOverrides(style: unknown): StyleOverrides {
  if (!style || typeof style !== "object" || Array.isArray(style)) return {}
  const out: Record<string, unknown> = {}
  for (const [token, value] of Object.entries(style as Record<string, unknown>)) {
    if (!(token in STYLE_TOKENS_SCHEMA.shape)) continue
    const parsed = STYLE_TOKENS_SCHEMA.shape[token as StyleTokenName].safeParse(value)
    if (parsed.success) out[token] = parsed.data
  }
  return out as StyleOverrides
}

// ---------------------------------------------------------------------------
// Resolution.

export interface ResolvedTheme {
  id: ThemeId
  label: string
  tokens: StyleTokens
  dark: boolean
  bg: string
  ink: string
  muted: string
  faint: string
  rule: string
  fill: string
  mark: string
  accent: string
  /** Accent mixed into the surface: table stripes, callout tints. */
  accentSoft: string
  heading: string
  /** Six chart colors; the first is the accent. */
  chart: readonly string[]
  /** Corner radius in pt. */
  radius: number
  bodyFamily: string
  headingFamily: string
  monoFamily: string
  serifBody: boolean
  scale: readonly number[]
  spacing: { paragraph: number; heading: number }
}

interface PublishingLike {
  theme?: unknown
  style?: unknown
  fontFamily?: unknown
  accentColor?: unknown
}

const LEGACY_FONT_IDS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(THEME_FONT_LABELS).flatMap(([id, family]) => [[id, id], [family, id]]),
)

/** The full token set for a document: preset, then legacy fields, then `style` overrides. */
export function resolveThemeTokens(publishing: PublishingLike | undefined): { preset: ThemePreset; tokens: StyleTokens } {
  const preset = themePreset(publishing?.theme)
  const legacy: StyleOverrides = {}
  const legacyFont = typeof publishing?.fontFamily === "string" ? LEGACY_FONT_IDS[publishing.fontFamily.trim()] : undefined
  if (legacyFont && (THEME_TEXT_FONTS as readonly string[]).includes(legacyFont) && !HEADING_ONLY_FONTS.has(legacyFont)) {
    legacy.bodyFont = legacyFont as StyleTokens["bodyFont"]
    // A document that only picked a body font keeps headings in the same face, as before themes.
    legacy.headingFont = legacyFont as StyleTokens["headingFont"]
  }
  if (typeof publishing?.accentColor === "string" && HEX.test(publishing.accentColor.trim())) {
    legacy.accent = publishing.accentColor.trim()
    // Before themes, a chosen (non-black) accent also colored the headings.
    if (!/^#0{3}(?:0{3})?$/.test(legacy.accent)) legacy.headingColor = "accent"
  }
  const overrides = sanitizeStyleOverrides(publishing?.style)
  return { preset, tokens: { ...preset.tokens, ...legacy, ...overrides } }
}

export function resolveTheme(publishing: PublishingLike | undefined): ResolvedTheme {
  const { preset, tokens } = resolveThemeTokens(publishing)
  const surface = SURFACES[tokens.surface]
  // An accent that is unreadable on this surface (an old document, a surface switch) falls back to ink.
  let accent = expandHex(tokens.accent)
  if (contrastRatio(accent, surface.bg) < MIN_ACCENT_CONTRAST) {
    accent = contrastRatio(preset.tokens.accent, surface.bg) >= MIN_ACCENT_CONTRAST ? preset.tokens.accent : surface.ink
  }
  const presetChart = preset.chart
  const chartOnSurface = presetChart.every((color) => contrastRatio(color, surface.bg) >= 1.8)
    ? presetChart
    : (surface.dark ? THEME_PRESETS.find((p) => p.id === "midnight")!.chart : THEME_PRESETS[0].chart)
  // The accent leads; the preset's own first color moves to the back when the accent replaced it.
  const others = [...chartOnSurface.slice(1), chartOnSurface[0]].filter((color) => color.toLowerCase() !== accent.toLowerCase())
  const chart = [accent, ...others].slice(0, 6)
  return {
    id: preset.id as ThemeId,
    label: preset.label,
    tokens,
    dark: surface.dark,
    bg: surface.bg,
    ink: surface.ink,
    muted: surface.muted,
    faint: surface.faint,
    rule: surface.rule,
    fill: surface.fill,
    mark: surface.mark,
    accent,
    accentSoft: mix(accent, surface.bg, surface.dark ? 0.82 : 0.9),
    heading: tokens.headingColor === "accent" ? accent : surface.ink,
    chart: chart.slice(0, 6),
    radius: CORNERS[tokens.corners],
    bodyFamily: THEME_FONT_LABELS[tokens.bodyFont],
    headingFamily: THEME_FONT_LABELS[tokens.headingFont],
    monoFamily: THEME_FONT_LABELS[tokens.monoFont],
    serifBody: SERIF_FONTS.has(tokens.bodyFont),
    scale: TYPE_SCALES[tokens.typeScale],
    spacing: SPACINGS[tokens.spacing],
  }
}

/** Font families a themed document needs loaded (body, headings, code). */
export function themeFontFamilies(publishing: PublishingLike | undefined): string[] {
  const theme = resolveTheme(publishing)
  return [...new Set([theme.bodyFamily, theme.headingFamily, theme.monoFamily])]
}

function cssFamily(family: string): string {
  return `"${family.replace(/["\\]/g, "")}"`
}

/** The theme as `--ul-*` custom properties, shared by print CSS and the editor page. */
export function themeCssVariables(theme: ResolvedTheme): Record<string, string> {
  const fallback = theme.serifBody ? `"Latin Modern Roman", serif` : `system-ui, sans-serif`
  const vars: Record<string, string> = {
    "--ul-bg": theme.bg,
    "--ul-ink": theme.ink,
    "--ul-muted": theme.muted,
    "--ul-faint": theme.faint,
    "--ul-rule": theme.rule,
    "--ul-fill": theme.fill,
    "--ul-mark": theme.mark,
    "--ul-accent": theme.accent,
    "--ul-accent-soft": theme.accentSoft,
    "--ul-heading": theme.heading,
    "--ul-font": `${cssFamily(theme.bodyFamily)}, ${fallback}`,
    "--ul-heading-font": `${cssFamily(theme.headingFamily)}, ${fallback}`,
    "--ul-mono": `${cssFamily(theme.monoFamily)}, "JetBrains Mono", ui-monospace, monospace`,
    "--ul-heading-weight": theme.tokens.headingWeight === "bold" ? "700" : "400",
    "--ul-radius": `${theme.radius}pt`,
    "--ul-space": `${theme.spacing.paragraph}em`,
    "--ul-heading-space": `${theme.spacing.heading}em`,
  }
  theme.scale.forEach((ratio, index) => { vars[`--ul-h${index + 1}`] = `${ratio}em` })
  theme.chart.forEach((color, index) => { vars[`--ul-chart-${index + 1}`] = color })
  return vars
}

export function themeCssDeclarations(theme: ResolvedTheme): string {
  return Object.entries(themeCssVariables(theme)).map(([name, value]) => `${name}: ${value};`).join("\n  ")
}

// ---------------------------------------------------------------------------
// Applying a change.

export interface StylePatch {
  /** Switch preset. Clears earlier overrides unless `style` is given too. */
  theme?: string | null
  /** Token overrides to merge; null removes one. */
  style?: Record<string, unknown> | null
}

/**
 * Apply a theme/style change to publishing settings. Switching theme starts
 * from that preset (earlier overrides, and the legacy font/accent fields, are
 * dropped) so the result is the curated look; `style` then merges token by
 * token. Throws nothing: call `styleIssues` first.
 */
export function applyStylePatch<T extends Record<string, unknown>>(publishing: T, patch: StylePatch): T {
  const next: Record<string, unknown> = { ...publishing }
  const switching = patch.theme !== undefined
  if (switching) {
    delete next.fontFamily
    delete next.accentColor
    delete next.style
    if (patch.theme === null || patch.theme === DEFAULT_THEME_ID) delete next.theme
    else next.theme = patch.theme
  }
  if (patch.style === null) {
    delete next.style
  } else if (patch.style) {
    const merged: Record<string, unknown> = { ...sanitizeStyleOverrides(next.style) }
    for (const [token, value] of Object.entries(patch.style)) {
      if (value === null || value === undefined) delete merged[token]
      else merged[token] = value
      // The style token now owns these; keep one source of truth.
      if (token === "bodyFont") delete next.fontFamily
      if (token === "accent") delete next.accentColor
    }
    // A body font picked on its own keeps the legacy behaviour of matching headings.
    if ("bodyFont" in patch.style && !("headingFont" in patch.style) && typeof publishing.fontFamily === "string" && merged.headingFont === undefined) {
      const legacy = LEGACY_FONT_IDS[publishing.fontFamily.trim()]
      if (legacy) merged.headingFont = legacy
    }
    const clean = sanitizeStyleOverrides(merged)
    // Overrides equal to the preset are noise.
    const preset = themePreset(next.theme)
    for (const token of Object.keys(clean) as StyleTokenName[]) {
      if (clean[token] === preset.tokens[token]) delete clean[token]
    }
    if (Object.keys(clean).length > 0) next.style = clean
    else delete next.style
  }
  return next as T
}

/** A compact description of the token set, for agent guides and `--help`. */
export function describeStyleTokens(): string {
  return STYLE_TOKEN_NAMES.map((token) => {
    if (token === "accent") return `accent: hex color, contrast >= ${MIN_ACCENT_CONTRAST}:1 with the surface`
    return `${token}: ${tokenOptions(token)?.join(" | ") ?? "?"}`
  }).join("\n")
}
