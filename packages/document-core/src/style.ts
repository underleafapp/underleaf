import { z } from "zod"
import {
  type StyleTokens,
  DEFAULT_THEME_ID,
  resolveThemeTokens,
  STYLE_REF_SCHEMA,
  STYLE_TOKEN_NAMES,
  STYLE_TOKENS_SCHEMA,
  THEME_ID_SCHEMA,
  themePreset,
  type StyleRef,
  type ThemeId,
} from "./theme"

export { STYLE_REF_SCHEMA, type StyleRef }

/**
 * Styles: how a document looks. A style is its typefaces, text size, line
 * spacing and color, plus a character of its own (heading treatment, table
 * rules, corners, paragraph indents, paper) that comes with the style and is
 * not adjusted piece by piece.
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

export const STYLE_VALUES_SCHEMA = z.object({
  /** The built-in style these values started from; it supplies the chart palette. */
  base: THEME_ID_SCHEMA,
  tokens: STYLE_TOKENS_SCHEMA,
  layout: STYLE_LAYOUT_SCHEMA,
})
export type StyleValues = z.infer<typeof STYLE_VALUES_SCHEMA>

type Publishing = Record<string, unknown>

/** The style values a document has now: its resolved tokens and layout, defaults filled in. */
export function styleValuesOf(publishing: Publishing | undefined): StyleValues {
  const { preset, tokens } = resolveThemeTokens(publishing)
  const layout: Record<string, unknown> = {
    fontSize: preset.fontSize ?? DEFAULT_STYLE_LAYOUT.fontSize,
    lineSpacing: preset.lineSpacing ?? DEFAULT_STYLE_LAYOUT.lineSpacing,
  }
  for (const name of STYLE_LAYOUT_NAMES) {
    const parsed = STYLE_LAYOUT_SCHEMA.shape[name].safeParse(publishing?.[name])
    if (parsed.success) layout[name] = parsed.data
  }
  return { base: preset.id as ThemeId, tokens, layout: layout as StyleLayout }
}

/**
 * The publishing settings with a style applied: its tokens, text size and
 * line spacing written out, and `styleRef` set. Page layout and everything else the document owns is left alone.
 */
export function applyStyleValues<T extends Publishing>(publishing: T, values: StyleValues, ref: StyleRef | null): T {
  const next: Publishing = { ...publishing }
  if (values.base === DEFAULT_THEME_ID) delete next.theme
  else next.theme = values.base
  // Tokens are stored as differences from the base preset, which keeps files short.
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
