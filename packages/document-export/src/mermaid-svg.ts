import type { TextMeasurer } from "pele"
import { resolveTheme, type ResolvedTheme } from "@underleaf/document-core/theme"
import { renderFitted } from "./mermaid-fit"

export { forgetTextWidths } from "pele"

/**
 * The one Mermaid renderer, built on Pele: synchronous, no DOM, native SVG text.
 * The editor, the browser print view and the CLI all draw diagrams from this
 * output, so a diagram looks the same on every surface.
 */

export type MermaidTheme = "default" | "neutral" | "forest" | "dark"

/** Pele's theme variables (`--pele-<name>`), as concrete colors and sizes. */
export type PeleVariables = Partial<Record<
  "bg" | "fg" | "muted" | "line" | "surface" | "surface-alt" | "border" | "accent" | "radius"
  | "series-1" | "series-2" | "series-3" | "series-4" | "series-5" | "series-6" | "series-7" | "series-8",
  string
>>

/** How a diagram should look in a document: its font and Pele variables. */
export interface MermaidLook {
  fontFamily?: string
  variables: PeleVariables
}

export interface MermaidSvgOptions {
  /** The node's stored theme. `default` (or none) takes `look`; the others keep their own colors. */
  theme?: unknown
  look?: MermaidLook
  /** The diagram is drawn at about half the column's width, so it is laid out for that. */
  narrow?: boolean
  /** Text widths for layout; Pele measures with a canvas in the browser and with built-in metrics elsewhere. */
  measurer?: TextMeasurer
}

export interface MermaidSvgResult {
  svg: string
  width: number
  height: number
}

const NAMED_THEMES: Record<Exclude<MermaidTheme, "default">, PeleVariables> = {
  neutral: {
    bg: "#ffffff", fg: "#333333", muted: "#666666", line: "#666666", surface: "#eeeeee",
    "surface-alt": "#dddddd", border: "#999999", accent: "#555555",
  },
  forest: {
    bg: "#ffffff", fg: "#1b3a1b", muted: "#4f6f4f", line: "#2e6b2e", surface: "#cde498",
    "surface-alt": "#e7f2cf", border: "#13540c", accent: "#6eaa49",
  },
  dark: {
    bg: "#1f2020", fg: "#e6e6e6", muted: "#a6a6a6", line: "#d0d0d0", surface: "#2d3436",
    "surface-alt": "#3a4245", border: "#81b1db", accent: "#81b1db",
  },
}

export function isMermaidTheme(value: unknown): value is MermaidTheme {
  return value === "default" || value === "neutral" || value === "forest" || value === "dark"
}

/** A diagram in the document's colors, corners and font. */
export function mermaidLookOf(theme: ResolvedTheme, fontFamily?: string): MermaidLook {
  const family = fontFamily ?? theme.bodyFamily
  const variables: PeleVariables = {
    bg: theme.bg, fg: theme.ink, muted: theme.muted, line: theme.muted, surface: theme.accentSoft,
    "surface-alt": theme.fill, border: theme.accent, accent: theme.accent,
    // Radius is in pt; Pele draws in px.
    radius: `${Math.round(Math.min(12, theme.radius * (4 / 3)) * 100) / 100}px`,
  }
  theme.chart.slice(0, 8).forEach((color, index) => {
    variables[`series-${index + 1}` as keyof PeleVariables] = color
  })
  return { fontFamily: `'${family}', sans-serif`, variables }
}

/** The look of a diagram in a document with these publishing settings. */
export function documentMermaidLook(publishing: Parameters<typeof resolveTheme>[0]): MermaidLook {
  return mermaidLookOf(resolveTheme(publishing))
}

/** Render Mermaid source to a self-contained SVG. Throws Pele's error for bad or unsupported source. */
export function renderMermaidSvg(source: string, options: MermaidSvgOptions = {}): MermaidSvgResult {
  const text = source.trim()
  if (!text) throw new Error("Diagram source is empty")
  const named = isMermaidTheme(options.theme) && options.theme !== "default" ? NAMED_THEMES[options.theme] : undefined
  const fontFamily = options.look?.fontFamily
  const result = renderFitted(text, {
    narrow: options.narrow === true,
    ...(fontFamily ? { fontFamily } : {}),
    ...(options.measurer ? { measurer: options.measurer } : {}),
    // Links and images are not part of a printed diagram.
    links: false,
    images: false,
  })
  let svg = bakePeleVariables(result.svg, { ...(named ? {} : options.look?.variables), ...named }, fontFamily)
  // A named theme brings its own page: a dark diagram stays readable on white paper.
  if (named?.bg) svg = svg.replace(/^<svg([^>]*?) style="/, `<svg$1 style="background:${named.bg};`)
  return { svg, width: result.width, height: result.height }
}

const PELE_VAR = /var\(--pele-([a-z0-9-]+)\s*,\s*([^()]*)\)/g
const LOCAL_DEFINITION = /--_([a-z0-9]+):([^;"]*);?/g
const LOCAL_VAR = /var\(--_([a-z0-9]+)\)/g

/** Keep a value inside a double-quoted attribute and a CSS declaration. */
function attributeSafe(value: string): string {
  return value.replace(/"/g, "'").replace(/[<>&;]/g, "")
}

/**
 * Replace Pele's CSS variables with concrete values. The SVG then needs no
 * stylesheet: it looks the same inline, in an <img>, and in the non-browser
 * rasterizers behind DOCX and LaTeX figures.
 */
export function bakePeleVariables(svg: string, variables: PeleVariables, fontFamily?: string): string {
  const values: Record<string, string> = { ...variables, ...(fontFamily ? { font: fontFamily } : {}) }
  let out = svg.replace(PELE_VAR, (_whole, name: string, fallback: string) => attributeSafe(values[name] ?? fallback.trim()))
  const locals = new Map<string, string>()
  for (const match of out.matchAll(LOCAL_DEFINITION)) locals.set(match[1], match[2].trim())
  out = out.replace(LOCAL_DEFINITION, "")
  out = out.replace(LOCAL_VAR, (whole, name: string) => locals.get(name) ?? whole)
  // Corner radius set in CSS becomes attributes, which every SVG renderer reads.
  return out.replace(/style="rx:([\d.]+)(?:px)?;?([^"]*)"/g, (_whole, radius: string, rest: string) =>
    `rx="${radius}" ry="${radius}"${rest.trim() ? ` style="${rest}"` : ""}`)
}
