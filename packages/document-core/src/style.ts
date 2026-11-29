import { z } from "zod"
import { digest } from "./digest"
import {
  CURRENT_THEME_PRESETS,
  type StyleTokens,
  DEFAULT_THEME_ID,
  resolveThemeTokens,
  STYLE_REF_SCHEMA,
  STYLE_TOKEN_NAMES,
  STYLE_TOKENS_SCHEMA,
  THEME_ID_SCHEMA,
  THEME_PRESETS,
  themePreset,
  type StyleRef,
  type ThemeId,
} from "./theme"

export { STYLE_REF_SCHEMA, type StyleRef }

/**
 * Styles: how a document looks. A style is its typefaces, text size, line
 * spacing and color, plus a character of its own (heading treatment, table
 * rules, corners, paragraph indents, paper) that comes with the style and is
 * not adjusted piece by piece. Built-in styles and the ones people save are
 * the same shape.
 *
 * Page layout is not part of a style: columns, margins, paper, heading
 * numbering, justification, running header and footer, chapter breaks and
 * equation numbers belong to the document, as do its title block, header and
 * footer text and watermark. Applying a style never touches them.
 *
 * Applying a style writes its values into the document's publishing settings
 * (tokens as differences from the built-in preset the style is based on,
 * which never changes once shipped), so a file renders the same on a computer
 * that has never seen the style. `publishing.styleRef` only records where the
 * values came from, for the "Edited" state and "Apply update" in the editor.
 */

export const HEADING_NUMBERING_OPTIONS = ["off", "1", "1.1", "1.1.1", "I", "I.1", "a", "a.1"] as const

/** The text measures a style sets. Unknown keys (page layout saved by older versions) are dropped. */
export const STYLE_LAYOUT_SCHEMA = z.object({
  fontSize: z.number().min(8).max(16),
  lineSpacing: z.number().min(0.3).max(1.5),
})
export type StyleLayout = z.infer<typeof STYLE_LAYOUT_SCHEMA>
export type StyleLayoutName = keyof StyleLayout
export const STYLE_LAYOUT_NAMES = Object.keys(STYLE_LAYOUT_SCHEMA.shape) as StyleLayoutName[]

/** What an unset publishing field means. */
export const DEFAULT_STYLE_LAYOUT: StyleLayout = { fontSize: 11, lineSpacing: 0.65 }

/**
 * Typeface pairings people choose from: body, headings and code, set
 * together so every choice is a combination that works.
 */
export const TYPEFACES = [
  { id: "latin-modern", label: "Latin Modern", bodyFont: "latin-modern", headingFont: "latin-modern", monoFont: "jetbrains-mono" },
  { id: "source-serif", label: "Source Serif", bodyFont: "source-serif-4", headingFont: "source-serif-4", monoFont: "source-code-pro" },
  { id: "garamond", label: "Garamond", bodyFont: "eb-garamond", headingFont: "eb-garamond", monoFont: "source-code-pro" },
  { id: "lora", label: "Lora", bodyFont: "lora", headingFont: "lora", monoFont: "ibm-plex-mono" },
  { id: "serif-inter", label: "Source Serif and Inter", bodyFont: "source-serif-4", headingFont: "inter", monoFont: "jetbrains-mono" },
  { id: "serif-playfair", label: "Source Serif and Playfair", bodyFont: "source-serif-4", headingFont: "playfair-display", monoFont: "ibm-plex-mono" },
  { id: "inter", label: "Inter", bodyFont: "inter", headingFont: "inter", monoFont: "jetbrains-mono" },
  { id: "source-sans", label: "Source Sans", bodyFont: "source-sans-3", headingFont: "source-sans-3", monoFont: "source-code-pro" },
  { id: "plex", label: "IBM Plex", bodyFont: "ibm-plex-sans", headingFont: "ibm-plex-sans", monoFont: "ibm-plex-mono" },
] as const satisfies readonly { id: string; label: string; bodyFont: StyleTokens["bodyFont"]; headingFont: StyleTokens["headingFont"]; monoFont: StyleTokens["monoFont"] }[]
export type Typeface = (typeof TYPEFACES)[number]

/** The pairing a set of tokens uses, matched on body and heading faces; undefined for a mix no pairing has. */
export function typefaceOf(tokens: Pick<StyleTokens, "bodyFont" | "headingFont">): Typeface | undefined {
  return TYPEFACES.find((face) => face.bodyFont === tokens.bodyFont && face.headingFont === tokens.headingFont)
}

export const STYLE_VALUES_SCHEMA = z.object({
  /** The built-in style these values started from; it supplies the chart palette. */
  base: THEME_ID_SCHEMA,
  tokens: STYLE_TOKENS_SCHEMA,
  layout: STYLE_LAYOUT_SCHEMA,
})
export type StyleValues = z.infer<typeof STYLE_VALUES_SCHEMA>


export interface StyleDefinition {
  /** `builtin:<theme id>` or `user:<id>`. */
  id: string
  name: string
  description: string
  builtIn: boolean
  values: StyleValues
}

const BUILT_IN_LAYOUTS: Partial<Record<ThemeId, Partial<StyleLayout>>> = {
  humanities: { fontSize: 12 },
  memo: { fontSize: 10.5 },
  spec: { fontSize: 10.5 },
  editorial: { lineSpacing: 0.8 },
  // Retired layout recipes keep their text measures; their page layout is in RETIRED_STYLE_PAGE_LAYOUTS.
  thesis: { fontSize: 12, lineSpacing: 0.8 },
  manuscript: { fontSize: 12, lineSpacing: 1 },
  conference: { fontSize: 10, lineSpacing: 0.55 },
}

/**
 * The page layout the retired layout recipes used to set. Applying one of
 * them by name (an older agent or script) still gets it, as page settings.
 */
export const RETIRED_STYLE_PAGE_LAYOUTS: Readonly<Record<string, Record<string, unknown>>> = {
  conference: { columns: 2, margin: "compact", justify: true, headingNumbering: "1.1" },
  thesis: { margin: "wide", justify: true, headingNumbering: "1.1", chapterBreaks: true, header: true, headerSection: true },
  manuscript: {},
}

export const builtInStyleId = (themeId: string) => `builtin:${themeId}`

function builtInStyle(preset: (typeof THEME_PRESETS)[number]): StyleDefinition {
  return {
    id: builtInStyleId(preset.id),
    name: preset.label,
    description: preset.description,
    builtIn: true,
    values: { base: preset.id, tokens: { ...preset.tokens }, layout: { ...DEFAULT_STYLE_LAYOUT, ...BUILT_IN_LAYOUTS[preset.id] } },
  }
}

/** The styles offered in the gallery and to agents, in gallery order. */
export const BUILT_IN_STYLES: readonly StyleDefinition[] = CURRENT_THEME_PRESETS.map((preset) => builtInStyle(preset as (typeof THEME_PRESETS)[number]))
/** Every built-in, including the retired ones older documents still name. */
const ALL_BUILT_IN_STYLES: readonly StyleDefinition[] = THEME_PRESETS.map(builtInStyle)

export function builtInStyleById(id: string): StyleDefinition | undefined {
  const key = id.startsWith("builtin:") ? id : builtInStyleId(id)
  return ALL_BUILT_IN_STYLES.find((style) => style.id === key)
}

type Publishing = Record<string, unknown>

/** The style values a document has now: its resolved tokens and layout, defaults filled in. */
export function styleValuesOf(publishing: Publishing | undefined): StyleValues {
  const { preset, tokens } = resolveThemeTokens(publishing)
  const layout: Record<string, unknown> = { ...DEFAULT_STYLE_LAYOUT }
  for (const name of STYLE_LAYOUT_NAMES) {
    const parsed = STYLE_LAYOUT_SCHEMA.shape[name].safeParse(publishing?.[name])
    if (parsed.success) layout[name] = parsed.data
  }
  return { base: preset.id as ThemeId, tokens, layout: layout as StyleLayout }
}

/** Every primitive, as `tokens.<name>` and `layout.<name>`, whose value differs between two styles. */
export function styleDifferences(a: StyleValues, b: StyleValues): string[] {
  const changed: string[] = []
  for (const name of STYLE_TOKEN_NAMES) {
    const x = a.tokens[name]
    const y = b.tokens[name]
    if (name === "accent" ? String(x).toLowerCase() !== String(y).toLowerCase() : x !== y) changed.push(`tokens.${name}`)
  }
  for (const name of STYLE_LAYOUT_NAMES) if (a.layout[name] !== b.layout[name]) changed.push(`layout.${name}`)
  return changed
}

/**
 * The publishing settings with a style applied: its tokens, text size and
 * line spacing written out, the legacy font and accent fields dropped, and
 * `styleRef` set. Page layout and everything else the document owns is left alone.
 */
export function applyStyleValues<T extends Publishing>(publishing: T, values: StyleValues, ref: StyleRef | null): T {
  const next: Publishing = { ...publishing }
  delete next.fontFamily
  delete next.accentColor
  if (values.base === DEFAULT_THEME_ID) delete next.theme
  else next.theme = values.base
  // Tokens are stored as differences from the base preset. Built-in presets are never edited once shipped
  // (a retired one stays, marked legacy), so this renders the same forever and keeps files short.
  const base = themePreset(values.base).tokens
  const style: Record<string, unknown> = {}
  for (const name of STYLE_TOKEN_NAMES) if (values.tokens[name] !== base[name]) style[name] = values.tokens[name]
  if (Object.keys(style).length > 0) next.style = style
  else delete next.style
  for (const name of STYLE_LAYOUT_NAMES) next[name] = values.layout[name]
  if (ref) next.styleRef = ref
  else delete next.styleRef
  return next as T
}

/** A stored `styleRef`, if it is well formed. */
export function storedStyleRef(publishing: Publishing | undefined): StyleRef | undefined {
  const parsed = STYLE_REF_SCHEMA.safeParse(publishing?.styleRef)
  return parsed.success ? parsed.data : undefined
}

/**
 * The style a document follows. A document saved before styles has no
 * `styleRef`: it is matched to the built-in it is closest to (its own
 * preset first), so a conference-template document reads as Conference
 * rather than as a heavily modified Classic.
 */
export function inferStyle(publishing: Publishing | undefined, library: readonly StyleDefinition[] = []): { style: StyleDefinition; ref: StyleRef; known: boolean } {
  const stored = storedStyleRef(publishing)
  if (stored) {
    const style = [...library, ...ALL_BUILT_IN_STYLES].find((candidate) => candidate.id === stored.id)
    if (style) return { style, ref: stored, known: true }
    // Saved on another computer, or deleted: the document's own values stand in for it.
    return { style: { id: stored.id, name: stored.name, description: "", builtIn: false, values: styleValuesOf(publishing) }, ref: stored, known: false }
  }
  const current = styleValuesOf(publishing)
  const own = builtInStyleById(themePreset(publishing?.theme).id)!
  const candidates = [own, ...BUILT_IN_STYLES.filter((style) => style.id !== own.id)]
  let best = own
  let bestCount = styleDifferences(current, own.values).length
  for (const candidate of candidates.slice(1)) {
    const count = styleDifferences(current, candidate.values).length
    if (count < bestCount) { best = candidate; bestCount = count }
  }
  return { style: best, ref: { id: best.id, name: best.name }, known: true }
}

/** A saved style's content hash, so a document can tell when the style it follows has changed. */
export async function styleRevision(name: string, values: StyleValues): Promise<string> {
  return `sha256:${(await digest({ name, values })).slice(0, 16)}`
}

/**
 * A style as a `setPublishing` request: every value it sets, and null for
 * every field it clears, so applying it gives the same settings as
 * `applyStyleValues` whatever the document had before.
 */
export function stylePublishingPatch(values: StyleValues, ref: StyleRef | null): Record<string, unknown> {
  const applied = applyStyleValues({} as Publishing, values, ref)
  const patch: Record<string, unknown> = { fontFamily: null, accentColor: null, theme: null, style: null, styleRef: null }
  return { ...patch, ...applied }
}

/** A built-in style by plain id (`conference`) or `builtin:` id, or undefined. Retired styles are not offered. */
export function currentBuiltInStyle(id: string): StyleDefinition | undefined {
  const key = id.startsWith("builtin:") ? id : builtInStyleId(id)
  return BUILT_IN_STYLES.find((style) => style.id === key)
}
