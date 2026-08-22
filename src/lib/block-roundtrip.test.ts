import { describe, it, expect, vi, afterEach } from "vitest"
import { ALL_BLOCK_TYPES, getDefaultData, type Block, type BlockType } from "@/types/block"
import type { PdfOptions } from "@/lib/api"
import { serializeBlock, serializeBlocks, deserializeBlock, type SerializedBlock } from "./block-serialization"
import { buildUnderleafDraftData, exportToUnderleafBlob, parseUnderleafFile } from "./storage-adapter"
import { StoredBlockSchema, validateUnderleafFile, CURRENT_FORMAT_VERSION } from "./validation"
import { restoreBlocksFromSnapshot, loadDraft, saveDraft, type VersionSnapshot } from "./draft-storage"

// ─── Seeded PRNG (mulberry32) ──────────────────────────────────────────────

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)]
}

const ASCII_POOL = `abcXYZ019 _-'"\\\n\t{}[]():;,.!?$%&@#+*/=<>^~|`
const UNICODE_POOL = ["é", "ü", "ß", "ñ", "مرحبا", "你好", "🎉", "🏳️‍🌈", "\uD800", "\u0000", "⁉", "👍🏽"]

function randString(rng: () => number, maxLen = 8): string {
  const len = Math.floor(rng() * maxLen)
  let out = ""
  for (let i = 0; i < len; i++) {
    out += rng() < 0.15
      ? pick(rng, UNICODE_POOL)
      : ASCII_POOL[Math.floor(rng() * ASCII_POOL.length)]
  }
  return out
}

// ─── Constrained-value knowledge (mirrors validation.ts ranges) ───────────

const INT_RANGES: Record<string, [number, number]> = {
  level: [1, 6],
  columns: [1, 3],
  borderWidth: [0, 20],
  start: [1, 100],
  id: [1, 1_000_000],
  number: [1, 1000],
}

const FLOAT_RANGES: Record<string, [number, number]> = {
  borderRadius: [0, 50],
  barBorderRadius: [0, 50],
  strokeWidth: [0, 20],
  opacity: [0, 1],
  size: [0, 50],
  x: [0, 1],
  y: [0, 1],
}

const ENUM_KEYS: Record<string, string[]> = {
  alignment: ["left", "center", "right"],
  theme: ["default", "neutral", "forest", "dark"],
  layout: ["horizontal", "stacked"],
  shapeType: ["rect", "circle", "line"],
}

const VARIANT_BY_TYPE: Partial<Record<BlockType, string[]>> = {
  callout: ["info", "warning", "tip", "danger", "note"],
  blockquote: ["bordered", "minimal"],
  definition: ["inline", "card"],
  section: ["plain", "decorative"],
  code: ["default", "minimal", "bordered", "terminal"],
  table: ["default", "minimal"],
  problem: ["standard", "compact", "boxed"],
  hr: ["line", "dashed", "dotted", "thick", "spacer"],
}

function randNumber(rng: () => number, key: string): number {
  const ir = INT_RANGES[key]
  if (ir) return ir[0] + Math.floor(rng() * (ir[1] - ir[0] + 1))
  const fr = FLOAT_RANGES[key]
  if (fr) return fr[0] + rng() * (fr[1] - fr[0])
  return rng() < 0.3 ? Math.floor(rng() * 1000) : rng() * 2000 - 1000
}

// ─── Mutation generator ────────────────────────────────────────────────────

function genJsonValue(rng: () => number, depth: number): unknown {
  if (depth <= 0) return randString(rng)
  const r = rng()
  if (r < 0.3) return randString(rng)
  if (r < 0.55) return randNumber(rng, "generic")
  if (r < 0.7) return rng() < 0.5
  if (r < 0.85) return null
  if (r < 0.95) return Array.from({ length: Math.floor(rng() * 3) }, () => genJsonValue(rng, depth - 1))
  const obj: Record<string, unknown> = {}
  const keys = Math.floor(rng() * 3)
  for (let i = 0; i < keys; i++) obj[`k${i}`] = genJsonValue(rng, depth - 1)
  return obj
}

function genStroke(rng: () => number): Record<string, unknown> {
  const n = 1 + Math.floor(rng() * 6)
  const points = Array.from({ length: n }, () => [rng() * 2000 - 1000, rng() * 2000 - 1000])
  const stroke: Record<string, unknown> = {
    id: Math.floor(rng() * 1_000_000),
    pen: "pen",
    color: pick(rng, ["#000000", "#ff0000", "#00ff00", "#123456"]),
    size: rng() * 50,
    opacity: rng(),
    points,
  }
  if (rng() < 0.5) stroke.erase = rng() < 0.5
  if (rng() < 0.3) stroke.shape = genJsonValue(rng, 2)
  return stroke
}

function mutateData(type: BlockType, data: Record<string, unknown>, rng: () => number, depth: number): Record<string, unknown> {
  const out: Record<string, unknown> = { ...data }
  for (const key of Object.keys(out)) {
    out[key] = mutateValue(type, key, out[key], rng, depth)
  }
  if (type === "drawing" && Array.isArray(out.strokes)) {
    out.strokes = Array.from({ length: Math.floor(rng() * 3) }, () => genStroke(rng))
  }
  if (rng() < 0.6) {
    const extraKeys = Math.floor(rng() * 3)
    for (let i = 0; i < extraKeys; i++) {
      out[`zz_extra_${i}_${Math.floor(rng() * 1e6)}`] = genJsonValue(rng, 2)
    }
  }
  return out
}

function mutateValue(type: BlockType, key: string, value: unknown, rng: () => number, depth: number): unknown {
  if (key === "file") return value === null ? null : value
  if (key === "variant" && VARIANT_BY_TYPE[type]) return pick(rng, VARIANT_BY_TYPE[type]!)
  if (ENUM_KEYS[key]) return pick(rng, ENUM_KEYS[key])
  if (key === "fontFamily") return randString(rng, 64)
  if (key === "crop") return { x: rng(), y: rng(), width: 0.01 + rng() * 0.99, height: 0.01 + rng() * 0.99 }
  if (typeof value === "number") return randNumber(rng, key)
  if (typeof value === "boolean") return rng() < 0.5
  if (typeof value === "string") return key === "file" || key === "preview" ? value : randString(rng)
  if (Array.isArray(value)) {
    if (value.length === 0) return value
    const len = Math.floor(rng() * 4)
    return Array.from({ length: len }, (_, i) => mutateValue(type, key, value[i % value.length], rng, depth - 1))
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(obj)) {
      out[k] = mutateValue(type, k, obj[k], rng, depth - 1)
    }
    return out
  }
  if (value === null) return rng() < 0.8 ? null : genJsonValue(rng, depth - 1)
  return value
}

function genBlock(rng: () => number, type?: BlockType): Block {
  const t = type ?? pick(rng, ALL_BLOCK_TYPES)
  const data = mutateData(t, { ...getDefaultData(t) } as Record<string, unknown>, rng, 3)
  const block: Block = { id: `b-${Math.floor(rng() * 1e9)}`, type: t, data: data as Block["data"] }
  if (rng() < 0.5) block.name = randString(rng)
  if (rng() < 0.3) block.disabled = rng() < 0.5
  return block
}

// ─── Round-trip runners ────────────────────────────────────────────────────

function jsonRoundTrip<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function imageDataForStored(parsedData: Record<string, unknown>): Record<string, unknown> {
  return { ...parsedData, file: null, preview: "" }
}

function expectedCloudBlock(b: Block): Block {
  const stored = serializeBlock(b)
  const jsonStored = jsonRoundTrip(stored)
  if (b.type === "image") {
    return { id: jsonStored.id, type: "image", name: jsonStored.name, disabled: jsonStored.disabled, data: imageDataForStored(jsonStored.data) } as unknown as Block
  }
  return { id: jsonStored.id, type: jsonStored.type, name: jsonStored.name, disabled: jsonStored.disabled, data: jsonStored.data } as unknown as Block
}

function expectedFileBlock(b: Block): Block {
  const serialized = jsonRoundTrip(serializeBlock(b)) as SerializedBlock
  const parsed = StoredBlockSchema.parse(serialized) as SerializedBlock
  if (parsed.type === "image") {
    return { id: parsed.id, type: "image", name: parsed.name, disabled: parsed.disabled, data: imageDataForStored(parsed.data) } as unknown as Block
  }
  return { id: parsed.id, type: parsed.type, name: parsed.name, disabled: parsed.disabled, data: parsed.data } as unknown as Block
}

function roundTripCloud(blocks: Block[]): Block[] {
  const parsed = jsonRoundTrip({ blocks: serializeBlocks(blocks) })
  return parsed.blocks.map((r) => deserializeBlock(r))
}

async function roundTripFile(blocks: Block[]): Promise<{ ok: boolean; blocks: Block[]; error?: string }> {
  const data = await buildUnderleafDraftData(blocks, "roundtrip", {} as PdfOptions, "blank")
  const result = parseUnderleafFile(JSON.stringify(data))
  if ("error" in result) return { ok: false, blocks: [], error: result.error }
  return { ok: true, blocks: result.blocks }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

// ─── Category 1: every type round-trips its default data ──────────────────

describe("all block types baseline round-trip", () => {
  for (const type of ALL_BLOCK_TYPES) {
    it(`${type}: cloud + file round-trip default data`, async () => {
      const block: Block = { id: `id-${type}`, type, name: `Name ${type}`, data: getDefaultData(type) }
      expect(roundTripCloud([block])).toEqual([expectedCloudBlock(block)])

      const file = await roundTripFile([block])
      expect(file.error).toBeUndefined()
      expect(file.blocks).toEqual([expectedFileBlock(block)])
      expect(file.blocks[0].id).toBe(block.id)
      expect(file.blocks[0].type).toBe(type)
      expect(file.blocks[0].name).toBe(block.name)
    })
  }
})

// ─── Category 2: deep nesting ──────────────────────────────────────────────

describe("deep nesting", () => {
  function nested(depth: number): Record<string, unknown> {
    let node: unknown = "leaf"
    for (let i = 0; i < depth; i++) {
      node = i % 2 === 0 ? { next: node } : [node]
    }
    return node as Record<string, unknown>
  }

  it("200-deep unknown data key survives cloud + file round-trips", async () => {
    const block: Block = { id: "deep", type: "section", data: { heading: "h", content: "c", zz_deep: nested(200) } as any }
    expect(roundTripCloud([block])).toEqual([expectedCloudBlock(block)])
    const file = await roundTripFile([block])
    expect(file.error).toBeUndefined()
    expect(file.blocks).toEqual([expectedFileBlock(block)])
  })

  it("deep structure inside drawing stroke shape survives", async () => {
    const block: Block = {
      id: "deep-drawing",
      type: "drawing",
      data: { strokes: [{ id: 1, pen: "p", color: "#000", size: 2, opacity: 1, points: [[0, 0]], shape: nested(100) }], caption: "", alignment: "center", width: "100%" },
    } as any
    expect(roundTripCloud([block])).toEqual([expectedCloudBlock(block)])
    const file = await roundTripFile([block])
    expect(file.error).toBeUndefined()
  })

  // 50k-deep JSON.stringify sits right at JavaScriptCore's stack limit, so
  // this guarantee is V8-specific. Skip when running under bun test.
  const isBun = typeof (globalThis as any).Bun !== "undefined";
  (isBun ? it.skip : it)("50000-deep nesting survives both paths without stack overflow", async () => {
    const block: Block = { id: "insane", type: "section", data: { heading: "h", content: "c", zz_deep: nested(50_000) } as any }
    const cloud = roundTripCloud([block])
    expect(cloud[0].id).toBe("insane")
    expect(JSON.stringify((cloud[0].data as any).zz_deep)).toBe(JSON.stringify((jsonRoundTrip(block).data as any).zz_deep))
    const file = await roundTripFile([block])
    expect(file.error).toBeUndefined()
    expect(JSON.stringify((file.blocks[0].data as any).zz_deep)).toBe(JSON.stringify((jsonRoundTrip(block).data as any).zz_deep))
  })
})

// ─── Category 3: empty-but-schema-valid blocks ─────────────────────────────

describe("empty-but-valid blocks", () => {
  const emptyCases: Record<string, Block> = {
    "pagebreak with empty data": { id: "e1", type: "pagebreak", data: {} as any },
    "hr with empty data": { id: "e2", type: "hr", data: {} as any },
    "table with empty rows": { id: "e3", type: "table", data: { caption: "", headers: [], rows: [], showHeader: true } as any },
    "table with empty row cells": { id: "e4", type: "table", data: { caption: "", headers: ["", ""], rows: [[], [""]] } as any },
    "list with no items": { id: "e5", type: "list", data: { ordered: false, items: [], start: 1 } as any },
    "drawing with no strokes": { id: "e6", type: "drawing", data: { strokes: [], caption: "", alignment: "center", width: "100%" } as any },
    "barchart with no data": { id: "e7", type: "barchart", data: { title: "", labels: [], datasets: [], caption: "", colors: [] } as any },
    "bibliography with no entries": { id: "e8", type: "bibliography", data: { title: "References", entries: [] } as any },
    "contact with no links": { id: "e9", type: "contact", data: { name: "", title: "", email: "", phone: "", location: "", links: [], layout: "horizontal" } as any },
    "experience with empty bullets": { id: "e11", type: "experience", data: { company: "", location: "", role: "", startDate: "", endDate: "", isCurrent: false, description: "", bullets: [], technologies: [] } as any },
    "empty string fields": { id: "e12", type: "section", data: { heading: "", content: "", level: 1, columns: 1 } as any },
    "empty name and disabled false": { id: "e13", type: "section", name: "", disabled: false, data: { heading: "", content: "" } as any },
    "image with only stored url": { id: "e14", type: "image", data: { file: null, preview: "", caption: "", width: "100%" } as any },
    "ref with empty target": { id: "e15", type: "ref", data: { target: "", supplement: "" } as any },
  }

  for (const [label, block] of Object.entries(emptyCases)) {
    it(label, async () => {
      expect(roundTripCloud([block])).toEqual([expectedCloudBlock(block)])
      const file = await roundTripFile([block])
      expect(file.error).toBeUndefined()
      expect(file.blocks).toEqual([expectedFileBlock(block)])
    })
  }
})

// ─── Category 4: dangling refs / labels ────────────────────────────────────

describe("dangling refs and labels", () => {
  it("ref to a label no other block owns", async () => {
    const blocks: Block[] = [
      { id: "r1", type: "ref", data: { target: "deleted-label", supplement: "see elsewhere" } as any },
      { id: "s1", type: "section", data: { heading: "h", content: "c" } as any },
    ]
    expect(roundTripCloud(blocks)).toEqual(blocks.map(expectedCloudBlock))
    const file = await roundTripFile(blocks)
    expect(file.error).toBeUndefined()
    expect(file.blocks[0].data).toMatchObject({ target: "deleted-label" })
  })

  it("duplicate labels and labels that sanitize to the same typst label", async () => {
    const blocks: Block[] = [
      { id: "s1", type: "section", data: { heading: "h", content: "c", label: "foo bar" } as any },
      { id: "s2", type: "section", data: { heading: "h2", content: "c2", label: "foo-bar" } as any },
      { id: "s3", type: "section", data: { heading: "h3", content: "c3", label: "foo-bar" } as any },
      { id: "f1", type: "footnote", data: { content: "note", label: "" } as any },
    ]
    expect(roundTripCloud(blocks)).toEqual(blocks.map(expectedCloudBlock))
    const file = await roundTripFile(blocks)
    expect(file.error).toBeUndefined()
    expect(file.blocks.map((b) => (b.data as { label?: string }).label)).toEqual(["foo bar", "foo-bar", "foo-bar", ""])
  })

  it("disabled block's label is preserved", async () => {
    const blocks: Block[] = [
      { id: "s1", type: "section", disabled: true, data: { heading: "h", content: "c", label: "hidden-label" } as any },
      { id: "r1", type: "ref", data: { target: "hidden-label" } as any },
    ]
    const cloud = roundTripCloud(blocks)
    expect(cloud[0].disabled).toBe(true)
    expect(cloud[1].data).toMatchObject({ target: "hidden-label" })
    const file = await roundTripFile(blocks)
    expect(file.error).toBeUndefined()
    expect(file.blocks[0].disabled).toBe(true)
  })
})

// ─── Category 5: duplicate block ids ───────────────────────────────────────

describe("duplicate block ids", () => {
  it("cloud round-trip preserves duplicate ids verbatim", () => {
    const blocks: Block[] = [
      { id: "same", type: "section", data: { heading: "a", content: "1" } as any },
      { id: "same", type: "section", data: { heading: "b", content: "2" } as any },
    ]
    const out = roundTripCloud(blocks)
    expect(out.map((b) => b.id)).toEqual(["same", "same"])
  })

  it("file import rejects duplicate block ids with a clear error", async () => {
    const blocks: Block[] = [
      { id: "same", type: "section", data: { heading: "a", content: "1" } as any },
      { id: "same", type: "section", data: { heading: "b", content: "2" } as any },
    ]
    const file = await roundTripFile(blocks)
    expect(file.ok).toBe(false)
    expect(file.error).toContain("duplicate block id")
    expect(file.error).toContain('"same"')
  })
})

// ─── Category 6: cross-draft references (imageUrl without local file) ──────

describe("cross-draft references", () => {
  it("image with only a remote imageUrl keeps it through both paths", async () => {
    const block: Block = {
      id: "img-remote",
      type: "image",
      data: { file: null, preview: "", caption: "remote", width: "50%", imageUrl: "https://cdn.example.com/drafts/other-draft/img.png", contentType: "image/png", filename: "img.png", naturalWidth: 640, naturalHeight: 480 } as any,
    }
    const cloud = roundTripCloud([block])
    expect(cloud[0].data).toMatchObject({ imageUrl: "https://cdn.example.com/drafts/other-draft/img.png", contentType: "image/png", filename: "img.png" })

    const file = await roundTripFile([block])
    expect(file.error).toBeUndefined()
    expect(file.blocks[0].data).toMatchObject({ imageUrl: "https://cdn.example.com/drafts/other-draft/img.png" })
  })

  it("transient _imageId/_ext keys survive as plain data", async () => {
    const block: Block = { id: "m1", type: "mermaid", data: { source: "graph TD", caption: "", alignment: "center", width: "100%", _imageId: "image3", _ext: "svg" } as any }
    expect(roundTripCloud([block])).toEqual([expectedCloudBlock(block)])
    const file = await roundTripFile([block])
    expect(file.error).toBeUndefined()
    expect(file.blocks[0].data).toMatchObject({ _imageId: "image3", _ext: "svg" })
  })
})

// ─── Category 7: non-JSON values in data ───────────────────────────────────

describe("non-JSON values", () => {
  it("undefined-valued keys are dropped by cloud, defaulted by file import", async () => {
    const block: Block = { id: "u1", type: "section", data: { heading: "h", content: undefined } as any }
    const cloud = roundTripCloud([block])
    expect("content" in cloud[0].data).toBe(false)
    const file = await roundTripFile([block])
    expect(file.error).toBeUndefined()
    expect((file.blocks[0].data as any).content).toBe("")
  })

  it("NaN and Infinity become null in cloud and normalize to 0 on coerced import", async () => {
    const nanBlock: Block = { id: "n1", type: "image", data: { file: null, preview: "", caption: "", width: "100%", borderRadius: NaN } as any }
    const cloud = roundTripCloud([nanBlock])
    expect((cloud[0].data as any).borderRadius).toBeNull()

    const file = await roundTripFile([nanBlock])
    expect(file.error).toBeUndefined()
    expect((file.blocks[0].data as any).borderRadius).toBe(0)

    const infBlock: Block = { id: "n2", type: "shape", data: { shapeType: "rect", width: "100%", height: "50pt", fill: "", stroke: "#000000", strokeWidth: Infinity } as any }
    const file2 = await roundTripFile([infBlock])
    expect(file2.error).toBeUndefined()
    expect((file2.blocks[0].data as any).strokeWidth).toBe(0)
  })

  it("NaN in drawing stroke points is rejected by import with a path", async () => {
    const block: Block = { id: "n3", type: "drawing", data: { strokes: [{ id: 1, pen: "p", color: "#000", size: 2, opacity: 1, points: [[NaN, 1]] }], caption: "", alignment: "center", width: "100%" } as any }
    const file = await roundTripFile([block])
    expect(file.ok).toBe(false)
    expect(file.error).toContain("points")
  })

  it("-0 normalizes to 0", async () => {
    const block: Block = { id: "z1", type: "problem", data: { number: -0, question: "q", solution: "s" } as any }
    const cloud = roundTripCloud([block])
    expect(Object.is((cloud[0].data as any).number, -0)).toBe(false)
    expect((cloud[0].data as any).number).toBe(0)
  })

  it("Date objects serialize to ISO strings", async () => {
    const block: Block = { id: "d1", type: "section", data: { heading: "h", content: "c", zz_date: new Date("2020-01-02T03:04:05.000Z") } as any }
    const cloud = roundTripCloud([block])
    expect((cloud[0].data as any).zz_date).toBe("2020-01-02T03:04:05.000Z")
  })

  it("a File placed on a non-image block becomes an empty object", async () => {
    const block: Block = { id: "f1", type: "section", data: { heading: "h", content: "c", zz_file: new File(["x"], "f.txt", { type: "text/plain" }) } as any }
    const cloud = roundTripCloud([block])
    expect((cloud[0].data as any).zz_file).toEqual({})
    const file = await roundTripFile([block])
    expect(file.error).toBeUndefined()
    expect((file.blocks[0].data as any).zz_file).toEqual({})
  })

  it("function values are dropped", async () => {
    const block: Block = { id: "g1", type: "section", data: { heading: "h", content: "c", zz_fn: () => 42 } as any }
    const cloud = roundTripCloud([block])
    expect("zz_fn" in cloud[0].data).toBe(false)
  })

  it("BigInt fails stringify gracefully", () => {
    const block: Block = { id: "big1", type: "section", data: { heading: "h", content: "c", zz_big: 1n } as any }
    expect(() => roundTripCloud([block])).toThrow()
  })

  it("circular data rejects cloud save without a fetch and rejects export", async () => {
    const block: Block = { id: "c1", type: "section", data: { heading: "h", content: "c" } } as any
    ;(block.data as any).zz_circular = block.data
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    await expect(saveDraft("d1", "t", {} as PdfOptions, [block], null)).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
    await expect(exportToUnderleafBlob([block], "t", {} as PdfOptions)).rejects.toThrow()
  })
})

// ─── Category 8: unicode / extreme strings ─────────────────────────────────

describe("unicode and extreme strings", () => {
  const strings = ["lone surrogate \uD800", "null byte \u0000", "emoji 🎉 family 👨‍👩‍👧‍👦", "quote \" backslash \\", "newline\n\ttab", "CRLF\r\n", "<script>alert(1)</script>", "…", "\uFEFF BOM"]
  for (const s of strings) {
    it(`round-trips ${JSON.stringify(s)}`, async () => {
      const block: Block = { id: "u", type: "section", name: s, data: { heading: s, content: s } as any }
      expect(roundTripCloud([block])).toEqual([expectedCloudBlock(block)])
      const file = await roundTripFile([block])
      expect(file.error).toBeUndefined()
      expect(file.blocks).toEqual([expectedFileBlock(block)])
    })
  }

  it("fontFamily at 64 chars passes, 65 chars rejected by import", async () => {
    const ok: Block = { id: "f1", type: "section", data: { heading: "h", content: "c", fontFamily: "x".repeat(64) } as any }
    const fileOk = await roundTripFile([ok])
    expect(fileOk.error).toBeUndefined()

    const tooLong: Block = { id: "f2", type: "section", data: { heading: "h", content: "c", fontFamily: "x".repeat(65) } as any }
    const fileBad = await roundTripFile([tooLong])
    expect(fileBad.ok).toBe(false)
    expect(fileBad.error).toContain("fontFamily")

    const cloud = roundTripCloud([tooLong])
    expect((cloud[0].data as any).fontFamily).toBe("x".repeat(65))
  })
})

// ─── Category 9: disabled / name preservation across all boundaries ────────

describe("disabled and name preservation", () => {
  it("disabled + name survive cloud, file, and snapshot restore", async () => {
    const blocks: Block[] = [
      { id: "d1", type: "section", name: "Named", disabled: true, data: { heading: "h", content: "c" } as any },
      { id: "d2", type: "image", name: "Img", disabled: true, data: { file: null, preview: "", caption: "c", width: "100%" } as any },
    ]
    const cloud = roundTripCloud(blocks)
    expect(cloud[0]).toMatchObject({ name: "Named", disabled: true })
    expect(cloud[1]).toMatchObject({ name: "Img", disabled: true })

    const file = await roundTripFile(blocks)
    expect(file.error).toBeUndefined()
    expect(file.blocks[0]).toMatchObject({ name: "Named", disabled: true })
    expect(file.blocks[1]).toMatchObject({ name: "Img", disabled: true })

    const snapshot: VersionSnapshot = {
      id: "snap1",
      draftId: "d1",
      timestamp: 1,
      title: "t",
      blockCount: 2,
      type: "manual_save",
      data: { blocks: serializeBlocks(blocks), title: "t", selectedId: null, pdfOptions: {} as PdfOptions },
    }
    const restored = await restoreBlocksFromSnapshot(snapshot)
    expect(restored[0]).toMatchObject({ name: "Named", disabled: true })
    expect(restored[1]).toMatchObject({ name: "Img", disabled: true })
  })

  it("disabled: false is not confused with disabled: true or undefined", async () => {
    const blocks: Block[] = [
      { id: "x1", type: "section", disabled: false, data: { heading: "h", content: "c" } as any },
      { id: "x2", type: "section", disabled: true, data: { heading: "h", content: "c" } as any },
      { id: "x3", type: "section", data: { heading: "h", content: "c" } as any },
    ]
    const file = await roundTripFile(blocks)
    expect(file.error).toBeUndefined()
    expect(file.blocks.map((b) => b.disabled)).toEqual([false, true, undefined])
  })
})

// ─── Category 10: variables on cloud load ──────────────────────────────────

describe("cloud loadDraft variables", () => {
  it("returns variables from the response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ title: "t", pdfOptions: {}, blocks: [], selectedId: null, updatedAt: 1, variables: [{ key: "k", value: "v" }] }),
    }))
    const draft = await loadDraft("d1")
    expect(draft?.variables).toEqual([{ key: "k", value: "v" }])
  })

  it("returns undefined variables when absent", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ title: "t", pdfOptions: {}, blocks: [], selectedId: null, updatedAt: 1 }),
    }))
    const draft = await loadDraft("d1")
    expect(draft?.variables).toBeUndefined()
  })
})

// ─── Category 11: _hasImage snapshot marker never leaks into blocks ────────

describe("_hasImage snapshot marker", () => {
  it("restore drops the transient marker", async () => {
    const stored = serializeBlocks([{ id: "i1", type: "image", data: { file: null, preview: "", caption: "c", width: "100%" } as any }])
    ;(stored[0] as unknown as { _hasImage?: boolean })._hasImage = true
    const snapshot: VersionSnapshot = {
      id: "snap1",
      draftId: "d1",
      timestamp: 1,
      title: "t",
      blockCount: 1,
      type: "auto_save",
      data: { blocks: stored, title: "t", selectedId: null, pdfOptions: {} as PdfOptions },
    }
    const restored = await restoreBlocksFromSnapshot(snapshot)
    expect("_hasImage" in restored[0]).toBe(false)
    expect((restored[0].data as Record<string, unknown>).file).toBeNull()
  })
})

// ─── Category 12: coercion drift across backends ───────────────────────────

describe("coercion drift", () => {
  it("cloud preserves raw '2', import normalizes to 2, both idempotent", async () => {
    const block: Block = { id: "l1", type: "section", data: { heading: "h", content: "c", level: "2" } as any }

    const cloud = roundTripCloud([block])
    expect((cloud[0].data as any).level).toBe("2")
    expect(roundTripCloud(cloud)).toEqual(cloud)

    const file = await roundTripFile([block])
    expect(file.error).toBeUndefined()
    expect((file.blocks[0].data as any).level).toBe(2)
    const file2 = await roundTripFile(file.blocks)
    expect(file2.error).toBeUndefined()
    expect(file2.blocks).toEqual(file.blocks)
  })
})

// ─── Category 13/14: import rejects garbage with clear errors ──────────────

describe("strict import rejection with clear errors", () => {
  async function expectRejected(stored: unknown, expectedPath: string) {
    const result = validateUnderleafFile({
      format: "underleaf",
      version: CURRENT_FORMAT_VERSION,
      title: "t",
      blocks: [stored],
      pdfOptions: {},
      images: {},
      metadata: { createdAt: 0, updatedAt: 0 },
    })
    expect(result.valid).toBe(false)
    if (!result.valid) {
      expect(result.error).toContain(expectedPath)
    }
  }

  it("name: null", async () => {
    await expectRejected({ id: "1", type: "section", name: null, data: { heading: "h", content: "c" } }, "name")
  })

  it("disabled: string", async () => {
    await expectRejected({ id: "1", type: "section", disabled: "true", data: { heading: "h", content: "c" } }, "disabled")
  })

  it("unknown future block type", async () => {
    await expectRejected({ id: "1", type: "futureBlockType", data: {} }, "blocks.0")
  })

  it("missing id", async () => {
    await expectRejected({ type: "section", data: { heading: "h", content: "c" } }, "id")
  })

  it("drawing stroke with empty points array", async () => {
    await expectRejected({ id: "1", type: "drawing", data: { strokes: [{ id: 1, pen: "p", color: "#000", size: 2, opacity: 1, points: [] }], caption: "", alignment: "center", width: "100%" } }, "points")
  })

  it("null in a non-coerced numeric field", async () => {
    await expectRejected({ id: "1", type: "image", data: { caption: "", width: "100%", crop: { x: null, y: 0, width: 0.5, height: 0.5 } } }, "crop.x")
  })

  it("cloud round-trip still passes the same garbage through untouched", () => {
    const garbage: Block = { id: "1", type: "section", name: null as any, disabled: "true" as any, data: { heading: "h", content: "c" } as any }
    const cloud = roundTripCloud([garbage])
    expect(cloud[0].name).toBeNull()
    expect(cloud[0].disabled).toBe("true")
  })
})

// ─── Category 15: unknown data keys (forward compat) ───────────────────────

describe("unknown data keys", () => {
  it("are preserved through both paths", async () => {
    const block: Block = { id: "k1", type: "section", data: { heading: "h", content: "c", futureField: { nested: [1, "two", { three: true }] }, anotherFuture: "v" } as any }
    expect(roundTripCloud([block])).toEqual([expectedCloudBlock(block)])
    const file = await roundTripFile([block])
    expect(file.error).toBeUndefined()
    expect(file.blocks[0].data).toMatchObject({ futureField: { nested: [1, "two", { three: true }] }, anotherFuture: "v" })
  })
})

// ─── Category 16: version migrations ───────────────────────────────────────

describe("version migrations", () => {
  function rawFile(version: unknown, extra: Record<string, unknown> = {}) {
    return { format: "underleaf", version, title: "t", blocks: [{ id: "1", type: "section", data: { heading: "h", content: "c" } }], pdfOptions: {}, images: {}, metadata: { createdAt: 0, updatedAt: 0 }, ...extra }
  }

  it("v1 migrates to current version with variables defaulted", () => {
    const res = validateUnderleafFile(rawFile(1))
    expect(res.valid).toBe(true)
    if (res.valid) {
      expect(res.data.version).toBe(CURRENT_FORMAT_VERSION)
      expect(res.data.variables).toEqual([])
    }
  })

  it("v2 migrates to current version with variables defaulted", () => {
    const res = validateUnderleafFile(rawFile(2))
    expect(res.valid).toBe(true)
    if (res.valid) {
      expect(res.data.version).toBe(CURRENT_FORMAT_VERSION)
      expect(res.data.variables).toEqual([])
    }
  })

  it("v2 with existing variables preserves them", () => {
    const res = validateUnderleafFile(rawFile(2, { variables: [{ key: "k", value: "v" }] }))
    expect(res.valid).toBe(true)
    if (res.valid) expect(res.data.variables).toEqual([{ key: "k", value: "v" }])
  })

  it("v3 migrates to current version", () => {
    const res = validateUnderleafFile(rawFile(3))
    expect(res.valid).toBe(true)
    if (res.valid) expect(res.data.version).toBe(CURRENT_FORMAT_VERSION)
  })

  it("missing version is treated as v1 and migrated", () => {
    const { version: _v, ...rest } = rawFile(1)
    const res = validateUnderleafFile(rest)
    expect(res.valid).toBe(true)
    if (res.valid) expect(res.data.version).toBe(CURRENT_FORMAT_VERSION)
  })

  it("unsupported versions are rejected with a clear error", () => {
    for (const v of [0, 5, 99]) {
      const res = validateUnderleafFile(rawFile(v))
      expect(res.valid).toBe(false)
      if (!res.valid) expect(res.error).toContain("Unsupported")
    }
  })

  it("float version is rejected by the schema", () => {
    const res = validateUnderleafFile(rawFile(4.5))
    expect(res.valid).toBe(false)
    if (!res.valid) expect(res.error).toContain("version")
  })

  it("unknown top-level keys are preserved", () => {
    const res = validateUnderleafFile(rawFile(4, { futureTopLevel: { a: 1 } }))
    expect(res.valid).toBe(true)
  })
})

// ─── Fuzz loop: seeded targeted mutation across all types and both paths ───

describe("seeded fuzz: random-but-schema-valid mutation", () => {
  const rng = mulberry32(42)
  const iterations = 30

  for (const type of ALL_BLOCK_TYPES) {
    it(`${type}: ${iterations} mutated round-trips stable on both paths`, async () => {
      for (let i = 0; i < iterations; i++) {
        const blocks: Block[] = [genBlock(rng, type)]
        if (rng() < 0.4) blocks.push(genBlock(rng))
        if (rng() < 0.2) blocks.push(genBlock(rng, "image"))

        const cloud = roundTripCloud(blocks)
        expect(cloud).toEqual(blocks.map(expectedCloudBlock))
        expect(roundTripCloud(cloud)).toEqual(cloud)

        const file = await roundTripFile(blocks)
        expect(file.error).toBeUndefined()
        expect(file.blocks).toEqual(blocks.map(expectedFileBlock))
        const file2 = await roundTripFile(file.blocks)
        expect(file2.error).toBeUndefined()
        expect(file2.blocks).toEqual(file.blocks)
      }
    })
  }

  it("mixed-type drafts round-trip identically across cloud and file paths", async () => {
    for (let i = 0; i < 30; i++) {
      const n = 1 + Math.floor(rng() * 6)
      const blocks = Array.from({ length: n }, () => genBlock(rng))
      const cloud = roundTripCloud(blocks)
      expect(cloud).toEqual(blocks.map(expectedCloudBlock))
      const file = await roundTripFile(blocks)
      expect(file.error).toBeUndefined()
      expect(file.blocks).toEqual(blocks.map(expectedFileBlock))
    }
  })
})
