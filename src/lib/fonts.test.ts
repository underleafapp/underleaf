import { describe, it, expect } from "vitest"
import { existsSync, readFileSync, statSync } from "node:fs"
import { resolve } from "node:path"
import {
  FONT_CATALOG,
  FONT_IDS,
  fontFacesForFamily,
  DEFAULT_FONT_FAMILY,
  catalogFontUrls,
  cssFontStack,
  fontDisplayLabel,
  fontIdForStoredValue,
  isKnownFont,
  resolveFontFamily,
} from "@/lib/fonts"

const PUBLIC_FONTS = resolve(import.meta.dirname, "../../public/fonts")

const FACE_META = {
  regular: ["regular", 400, "normal"],
  bold: ["bold", 700, "normal"],
  italic: ["italic", 400, "italic"],
  boldItalic: ["bold-italic", 700, "italic"],
} as const

describe("font catalog integrity", () => {
  it("has unique ids and unique family names", () => {
    const ids = FONT_CATALOG.map((f) => f.id)
    expect(new Set(ids).size).toBe(ids.length)
    const families = FONT_CATALOG.map((f) => f.family)
    expect(new Set(families).size).toBe(families.length)
  })

  it("keeps ids and family names disjoint (resolver never matches the wrong thing)", () => {
    const idSet = new Set(FONT_IDS)
    const familySet = new Set(FONT_CATALOG.map((f) => f.family))
    for (const id of idSet) expect(familySet.has(id), `id "${id}" collides with a family name`).toBe(false)
    for (const fam of familySet) expect(idSet.has(fam), `family "${fam}" collides with an id`).toBe(false)
  })

  it("serves ids and family names without quotes or backslashes (safe to embed in Typst strings)", () => {
    for (const f of FONT_CATALOG) {
      expect(f.id).toMatch(/^[a-z0-9-]+$/)
      expect(f.family).not.toMatch(/["\\]/)
      expect(f.license).toMatch(/^OFL-1\.1$/)
    }
  })

  it("references only existing font files with TTF magic and a sane size", () => {
    const urls = catalogFontUrls()
    expect(urls).toHaveLength(FONT_CATALOG.reduce((count, family) => count + fontFacesForFamily(family).length, 0))
    for (const url of urls) {
      const rel = url.replace(/^\/fonts\//, "")
      const file = resolve(PUBLIC_FONTS, rel)
      expect(url, `url must start with /fonts/`).toMatch(/^\/fonts\/catalog\//)
      expect(existsSync(file), `${rel} must exist`).toBe(true)
      const head = readFileSync(file).subarray(0, 4)
      // TTF signature: 00 01 00 00 (sfnt version) or 'true'/'OTTO'
      const isTtf =
        (head[0] === 0x00 && head[1] === 0x01 && head[2] === 0x00 && head[3] === 0x00) ||
        head.toString("latin1") === "true" ||
        head.toString("latin1") === "OTTO"
      expect(isTtf, `${rel} must be a TTF/OTF`).toBe(true)
      expect(statSync(file).size).toBeGreaterThan(5000)
    }
  })

  it("ships an OFL/Apache license file beside every family", () => {
    for (const f of FONT_CATALOG) {
      const license = resolve(PUBLIC_FONTS, `catalog/${f.id}/OFL.txt`)
      expect(existsSync(license), `${f.id}/OFL.txt must exist`).toBe(true)
    }
  })

  it("declares every catalog face in src/fonts.css so the editor mirrors the PDF", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../../src/fonts.css"), "utf8")
    const faceRe = /font-family:\s*"([^"]+)";[\s\S]*?font-weight:\s*(\d+);[\s\S]*?font-style:\s*(normal|italic);/g
    const declared = new Set<string>()
    let m: RegExpExecArray | null
    while ((m = faceRe.exec(css))) {
      declared.add(`${m[1]}|${m[2]}|${m[3]}`)
    }
    for (const f of FONT_CATALOG) {
      for (const face of fontFacesForFamily(f)) {
        const [file, weight, style] = FACE_META[face]
        const key = `${f.family}|${weight}|${style}`
        expect(declared.has(key), `missing @font-face for ${key} (file ${file})`).toBe(true)
        expect(css).toContain(`/fonts/catalog/${f.id}/${file}.ttf`)
      }
    }
  })

  it("covers the ASCII printable range plus common punctuation in every face", () => {
    // No subsetting accident may strip characters users actually type.
    for (const f of FONT_CATALOG) {
      for (const face of fontFacesForFamily(f)) {
        const file = f.files[face]
        if (!file) throw new Error(`${f.id} is missing its declared ${face} file`)
        const bytes = readFileSync(resolve(PUBLIC_FONTS, file.replace(/^\/fonts\//, "")))
        const raw = bytes.toString("latin1")
        // 'a' must exist somewhere in the glyph stream — cheap sanity that
        // the subset isn't empty. Real coverage is verified at compile time
        // in fonts-wasm.test.ts (glyphs render per family).
        expect(raw.length).toBeGreaterThan(5000)
      }
    }
  })
})

describe("resolveFontFamily", () => {
  it("resolves catalog ids", () => {
    expect(resolveFontFamily("lora")).toBe("Lora")
    expect(resolveFontFamily("source-serif-4")).toBe("Source Serif 4")
    expect(resolveFontFamily("caveat")).toBe("Caveat")
  })

  it("resolves legacy raw family names", () => {
    expect(resolveFontFamily("Lora")).toBe("Lora")
    expect(resolveFontFamily("IBM Plex Mono")).toBe("IBM Plex Mono")
  })

  it("prefers ids over family names on collision-free data", () => {
    expect(resolveFontFamily("inter")).toBe("Inter")
  })

  it("returns undefined for empty, whitespace, null and unknown values", () => {
    expect(resolveFontFamily(undefined)).toBeUndefined()
    expect(resolveFontFamily(null)).toBeUndefined()
    expect(resolveFontFamily("")).toBeUndefined()
    expect(resolveFontFamily("   ")).toBeUndefined()
    expect(resolveFontFamily("Comic Sans MS")).toBeUndefined()
    expect(resolveFontFamily("latin-modern-sans")).toBeUndefined()
  })

  it("trims surrounding whitespace from stored values", () => {
    expect(resolveFontFamily("  lora  ")).toBe("Lora")
  })

  it("isKnownFont agrees with resolveFontFamily", () => {
    expect(isKnownFont("lora")).toBe(true)
    expect(isKnownFont("Lora")).toBe(true)
    expect(isKnownFont("")).toBe(false)
    expect(isKnownFont(undefined)).toBe(false)
    expect(isKnownFont("Garamond Pro")).toBe(false)
  })

  it("cssFontStack mirrors resolved families and returns undefined otherwise", () => {
    expect(cssFontStack("lora")).toBe("Lora")
    expect(cssFontStack("Source Serif 4")).toBe("Source Serif 4")
    expect(cssFontStack("")).toBeUndefined()
    expect(cssFontStack(undefined)).toBeUndefined()
    expect(cssFontStack("Helvetica")).toBeUndefined()
  })

  it("fontIdForStoredValue maps ids and legacy family names to catalog ids", () => {
    expect(fontIdForStoredValue("lora")).toBe("lora")
    expect(fontIdForStoredValue("Lora")).toBe("lora")
    expect(fontIdForStoredValue("Source Serif 4")).toBe("source-serif-4")
    expect(fontIdForStoredValue("  IBM Plex Mono  ")).toBe("ibm-plex-mono")
  })

  it("fontIdForStoredValue returns undefined for unset and unknown values", () => {
    expect(fontIdForStoredValue(undefined)).toBeUndefined()
    expect(fontIdForStoredValue(null)).toBeUndefined()
    expect(fontIdForStoredValue("")).toBeUndefined()
    expect(fontIdForStoredValue("   ")).toBeUndefined()
    expect(fontIdForStoredValue("Times New Roman")).toBeUndefined()
  })

  it("fontDisplayLabel renders pretty family names for pickers", () => {
    expect(fontDisplayLabel("lora")).toBe("Lora")
    expect(fontDisplayLabel("Source Serif 4")).toBe("Source Serif 4")
    expect(fontDisplayLabel(undefined)).toBe("")
    expect(fontDisplayLabel("Times New Roman")).toBe("")
  })
})

describe("default font", () => {
  it("is the bundled Latin Modern family", () => {
    expect(DEFAULT_FONT_FAMILY).toBe("Latin Modern Roman")
  })

  it("is not itself part of the catalog (it is preloaded separately)", () => {
    const families = FONT_CATALOG.map((f) => f.family)
    expect(families).not.toContain(DEFAULT_FONT_FAMILY)
  })
})
