// Font catalog — the single source of truth for every font Underleaf can
// render. Pure TS with no DOM deps so it can be imported from the renderer,
// validation, the Typst WASM bootstrap, UI components, and the font
// acquisition scripts (`scripts/fonts/`).
//
// Every family name here must exactly match the name table of the bundled
// files in `public/fonts/catalog/<id>/` (verified by scripts/fonts/build.py
// and src/lib/fonts.test.ts). The compiler only knows fonts that are
// preloaded — a doc-level or per-block selection that resolves to nothing
// falls back to the document default instead of silently mis-rendering.

export type FontCategory = "serif" | "sans" | "handwriting" | "mono"

export const FONT_FACE_NAMES = ["regular", "bold", "italic", "boldItalic"] as const
export type FontFaceName = (typeof FONT_FACE_NAMES)[number]

export interface FontFaceFiles {
  /** Public URL path of the Regular face (weight 400, upright). */
  regular: string
  /** Weight 700, upright. */
  bold: string
  /** Weight 400, italic, when the family provides one. */
  italic?: string
  /** Weight 700, italic, when the family provides one. */
  boldItalic?: string
}

export interface FontFamily {
  /** Stable slug persisted in draft data. Never rename; reuse/alias instead. */
  id: string
  /** Typst family name, e.g. `#set text(font: "Lora")`. */
  family: string
  category: FontCategory
  files: FontFaceFiles
  /** Every bundled family is OFL-licensed; each ships `public/fonts/catalog/<id>/OFL.txt`. */
  license: "OFL-1.1"
  /** Provenance of the bundled binaries, for reproducibility. */
  source?: string
  /** Faces to acquire and expose. Omitted for the standard four-face families. */
  faces?: readonly FontFaceName[]
}

export const FONT_CATALOG = [
  {
    id: "source-serif-4",
    family: "Source Serif 4",
    category: "serif",
    license: "OFL-1.1",
    source: "https://github.com/google/fonts/tree/main/ofl/sourceserif4",
    files: {
      regular: "/fonts/catalog/source-serif-4/regular.ttf",
      bold: "/fonts/catalog/source-serif-4/bold.ttf",
      italic: "/fonts/catalog/source-serif-4/italic.ttf",
      boldItalic: "/fonts/catalog/source-serif-4/bold-italic.ttf",
    },
  },
  {
    id: "lora",
    family: "Lora",
    category: "serif",
    license: "OFL-1.1",
    source: "https://github.com/google/fonts/tree/main/ofl/lora",
    files: {
      regular: "/fonts/catalog/lora/regular.ttf",
      bold: "/fonts/catalog/lora/bold.ttf",
      italic: "/fonts/catalog/lora/italic.ttf",
      boldItalic: "/fonts/catalog/lora/bold-italic.ttf",
    },
  },
  {
    id: "eb-garamond",
    family: "EB Garamond",
    category: "serif",
    license: "OFL-1.1",
    source: "https://github.com/google/fonts/tree/main/ofl/ebgaramond",
    files: {
      regular: "/fonts/catalog/eb-garamond/regular.ttf",
      bold: "/fonts/catalog/eb-garamond/bold.ttf",
      italic: "/fonts/catalog/eb-garamond/italic.ttf",
      boldItalic: "/fonts/catalog/eb-garamond/bold-italic.ttf",
    },
  },
  {
    id: "playfair-display",
    family: "Playfair Display",
    category: "serif",
    license: "OFL-1.1",
    source: "https://github.com/google/fonts/tree/main/ofl/playfairdisplay",
    files: {
      regular: "/fonts/catalog/playfair-display/regular.ttf",
      bold: "/fonts/catalog/playfair-display/bold.ttf",
      italic: "/fonts/catalog/playfair-display/italic.ttf",
      boldItalic: "/fonts/catalog/playfair-display/bold-italic.ttf",
    },
  },
  {
    id: "inter",
    family: "Inter",
    category: "sans",
    license: "OFL-1.1",
    source: "https://github.com/google/fonts/tree/main/ofl/inter",
    files: {
      regular: "/fonts/catalog/inter/regular.ttf",
      bold: "/fonts/catalog/inter/bold.ttf",
      italic: "/fonts/catalog/inter/italic.ttf",
      boldItalic: "/fonts/catalog/inter/bold-italic.ttf",
    },
  },
  {
    id: "source-sans-3",
    family: "Source Sans 3",
    category: "sans",
    license: "OFL-1.1",
    source: "https://github.com/google/fonts/tree/main/ofl/sourcesans3",
    files: {
      regular: "/fonts/catalog/source-sans-3/regular.ttf",
      bold: "/fonts/catalog/source-sans-3/bold.ttf",
      italic: "/fonts/catalog/source-sans-3/italic.ttf",
      boldItalic: "/fonts/catalog/source-sans-3/bold-italic.ttf",
    },
  },
  {
    id: "ibm-plex-sans",
    family: "IBM Plex Sans",
    category: "sans",
    license: "OFL-1.1",
    source: "https://github.com/google/fonts/tree/main/ofl/ibmplexsans",
    files: {
      regular: "/fonts/catalog/ibm-plex-sans/regular.ttf",
      bold: "/fonts/catalog/ibm-plex-sans/bold.ttf",
      italic: "/fonts/catalog/ibm-plex-sans/italic.ttf",
      boldItalic: "/fonts/catalog/ibm-plex-sans/bold-italic.ttf",
    },
  },
  {
    id: "caveat",
    family: "Caveat",
    category: "handwriting",
    license: "OFL-1.1",
    source: "https://github.com/google/fonts/tree/main/ofl/caveat",
    faces: ["regular", "bold"],
    files: {
      regular: "/fonts/catalog/caveat/regular.ttf",
      bold: "/fonts/catalog/caveat/bold.ttf",
    },
  },
  {
    id: "jetbrains-mono",
    family: "JetBrains Mono",
    category: "mono",
    license: "OFL-1.1",
    source: "https://github.com/google/fonts/tree/main/ofl/jetbrainsmono",
    files: {
      regular: "/fonts/catalog/jetbrains-mono/regular.ttf",
      bold: "/fonts/catalog/jetbrains-mono/bold.ttf",
      italic: "/fonts/catalog/jetbrains-mono/italic.ttf",
      boldItalic: "/fonts/catalog/jetbrains-mono/bold-italic.ttf",
    },
  },
  {
    id: "ibm-plex-mono",
    family: "IBM Plex Mono",
    category: "mono",
    license: "OFL-1.1",
    source: "https://github.com/google/fonts/tree/main/ofl/ibmplexmono",
    files: {
      regular: "/fonts/catalog/ibm-plex-mono/regular.ttf",
      bold: "/fonts/catalog/ibm-plex-mono/bold.ttf",
      italic: "/fonts/catalog/ibm-plex-mono/italic.ttf",
      boldItalic: "/fonts/catalog/ibm-plex-mono/bold-italic.ttf",
    },
  },
  {
    id: "source-code-pro",
    family: "Source Code Pro",
    category: "mono",
    license: "OFL-1.1",
    source: "https://github.com/google/fonts/tree/main/ofl/sourcecodepro",
    files: {
      regular: "/fonts/catalog/source-code-pro/regular.ttf",
      bold: "/fonts/catalog/source-code-pro/bold.ttf",
      italic: "/fonts/catalog/source-code-pro/italic.ttf",
      boldItalic: "/fonts/catalog/source-code-pro/bold-italic.ttf",
    },
  },
] as const satisfies readonly FontFamily[]

export const FONT_IDS: readonly FontId[] = FONT_CATALOG.map((f) => f.id)

export type FontId = (typeof FONT_CATALOG)[number]["id"]

export const FONT_CATEGORIES = ["serif", "sans", "handwriting", "mono"] as const satisfies readonly FontCategory[]

export const FONT_CATEGORY_LABELS: Readonly<Record<FontCategory, string>> = {
  serif: "Serif",
  sans: "Sans",
  handwriting: "Handwriting",
  mono: "Monospace",
}

export function fontFacesForFamily(family: FontFamily): readonly FontFaceName[] {
  return family.faces ?? FONT_FACE_NAMES
}

function fontFileForFace(files: FontFaceFiles, face: FontFaceName): string | undefined {
  switch (face) {
    case "regular": return files.regular
    case "bold": return files.bold
    case "italic": return files.italic
    case "boldItalic": return files.boldItalic
  }
}

/**
 * The family that renders when nothing is configured. Bundled with the app
 * (Latin Modern OTF files) so it can never fall back to a mismatched font.
 */
export const DEFAULT_FONT_FAMILY = "Latin Modern Roman"

const byId = new Map<string, FontFamily>(FONT_CATALOG.map((f) => [f.id, f]))
const byFamily = new Map<string, FontFamily>(FONT_CATALOG.map((f) => [f.family, f]))

/**
 * Resolve any stored value into the Typst family name to emit, or `undefined`
 * when the value must inherit/fall back.
 *
 * Accepts both catalog ids (what new selections persist) and legacy raw
 * family names (what old drafts stored, e.g. "Lora", "IBM Plex Mono").
 * Unresolvable values render as the document default rather than a wrong
 * font.
 */
export function resolveFontFamily(value?: string | null): string | undefined {
  if (!value) return undefined
  const v = value.trim()
  if (!v) return undefined
  return byId.get(v)?.family ?? byFamily.get(v)?.family
}

/**
 * The catalog id behind any stored value, or `undefined` when the value does
 * not resolve. Select components key their items by id, so a stored legacy
 * family name must be normalized back to its id to display (and highlight)
 * the right item.
 */
export function fontIdForStoredValue(value?: string | null): string | undefined {
  if (!value) return undefined
  const v = value.trim()
  if (!v) return undefined
  return byId.get(v)?.id ?? byFamily.get(v)?.id
}

/**
 * Pretty family name for a stored font value, or `""` when the value is
 * unset/unresolvable. Select items are keyed by id but the trigger must show
 * the human family name ("Source Serif 4", not "source-serif-4") — Base UI's
 * SelectValue renders the raw value string by default, so pickers pass this
 * through a custom value renderer.
 */
export function fontDisplayLabel(value?: string | null): string {
  const id = fontIdForStoredValue(value)
  return id ? byId.get(id)?.family ?? "" : ""
}

/** True when the stored value resolves to a bundled family. */
export function isKnownFont(value?: string | null): boolean {
  return resolveFontFamily(value) !== undefined
}

/**
 * CSS font-family stack mirroring a stored font value in the editor UI.
 * Returns `undefined` for unset/unknown values so callers inherit the UI
 * font. The family string is exactly the @font-face family declared in
 * src/fonts.css, so the canvas text matches the compiled PDF.
 */
export function cssFontStack(value?: string | null): string | undefined {
  const family = resolveFontFamily(value)
  return family ?? undefined
}

/** Every font file the Typst compiler must preload, in catalog order. */
export function catalogFontUrls(): string[] {
  return FONT_CATALOG.flatMap((family) => fontFacesForFamily(family)
    .map((face) => fontFileForFace(family.files, face))
    .filter((url): url is string => Boolean(url)))
}

/** Return only the files needed by the supplied stored font values. */
export function catalogFontUrlsForFamilies(values: Iterable<string | null | undefined>): string[] {
  const families = new Set<FontFamily>()
  for (const value of values) {
    const id = fontIdForStoredValue(value)
    if (id) {
      const family = byId.get(id)
      if (family) families.add(family)
    }
  }
  return Array.from(families).flatMap((family) =>
    fontFacesForFamily(family)
      .map((face) => fontFileForFace(family.files, face))
      .filter((url): url is string => Boolean(url)),
  )
}
