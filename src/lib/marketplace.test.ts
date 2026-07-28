import { describe, it, expect } from "vitest"

function parseJsonField<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T
    } catch {
      return fallback
    }
  }
  return value as T
}

interface NormalizedTemplate {
  id: string; name: string; description: string; category: string;
  icon: string | undefined; initialBlocks: unknown[];
  pdfDefaults: Record<string, unknown> | undefined;
  styleDefaults: Record<string, unknown> | undefined;
  preamble: string | undefined; tags: string[]; featured: boolean;
  upvotes: number; usageCount: number;
  author: { id: string; name: string; avatar: string | null };
  createdAt: string | undefined; updatedAt: string | undefined;
}

function normalizeMarketplaceTemplate(raw: Record<string, unknown>): NormalizedTemplate {
  const pdfDefaults = parseJsonField<Record<string, unknown> | null>(raw.pdf_defaults, null)
  const styleDefaults = parseJsonField<Record<string, unknown> | null>(raw.style_defaults, null)
  return {
    id: raw.id as string,
    name: raw.name as string,
    description: (raw.description as string) ?? "",
    category: (raw.category as string) ?? "",
    icon: (raw.icon as string) ?? undefined,
    initialBlocks: parseJsonField<unknown[]>(raw.initial_blocks, []),
    pdfDefaults: pdfDefaults ?? undefined,
    styleDefaults: (styleDefaults ?? undefined) as Record<string, unknown> | undefined,
    preamble: (raw.preamble as string) ?? undefined,
    tags: parseJsonField<string[]>(raw.tags, []),
    featured: (raw.featured as number) === 1,
    upvotes: (raw.upvotes as number) ?? 0,
    usageCount: (raw.usage_count as number) ?? 0,
    author: {
      id: raw.author_id as string,
      name: (raw.author_name as string) ?? "Anonymous",
      avatar: (raw.author_avatar as string) ?? null,
    },
    createdAt: raw.created_at ? String(raw.created_at) : undefined,
    updatedAt: raw.updated_at ? String(raw.updated_at) : undefined,
  }
}

describe("normalizeMarketplaceTemplate", () => {
  it("normalizes with all fields present", () => {
    const raw = {
      id: "tmpl-1",
      name: "Lab Report",
      description: "A lab report template",
      category: "education",
      icon: "flask",
      initial_blocks: '[{"type":"section"}]',
      pdf_defaults: '{"margin":"compact"}',
      style_defaults: '{"cover":"centered"}',
      preamble: "#set page()",
      tags: '["science","lab"]',
      featured: 1,
      upvotes: 42,
      usage_count: 100,
      author_id: "user-1",
      author_name: "Alice",
      author_avatar: "https://example.com/avatar.png",
      created_at: "2024-01-01",
      updated_at: "2024-06-01",
    }
    const result = normalizeMarketplaceTemplate(raw)
    expect(result.id).toBe("tmpl-1")
    expect(result.name).toBe("Lab Report")
    expect(result.description).toBe("A lab report template")
    expect(result.category).toBe("education")
    expect(result.icon).toBe("flask")
    expect(result.featured).toBe(true)
    expect(result.upvotes).toBe(42)
    expect(result.usageCount).toBe(100)
    expect(result.author.name).toBe("Alice")
    expect(result.tags).toEqual(["science", "lab"])
  })

  it("handles missing optional fields", () => {
    const raw = {
      id: "tmpl-2",
      name: "Basic",
      category: "general",
      author_id: "user-2",
    }
    const result = normalizeMarketplaceTemplate(raw)
    expect(result.description).toBe("")
    expect(result.icon).toBeUndefined()
    expect(result.preamble).toBeUndefined()
    expect(result.tags).toEqual([])
    expect(result.featured).toBe(false)
    expect(result.upvotes).toBe(0)
    expect(result.usageCount).toBe(0)
    expect(result.author.name).toBe("Anonymous")
    expect(result.author.avatar).toBeNull()
    expect(result.createdAt).toBeUndefined()
    expect(result.updatedAt).toBeUndefined()
  })

  it("handles featured as 0", () => {
    expect(normalizeMarketplaceTemplate({ id: "t", name: "T", category: "g", author_id: "a", featured: 0 }).featured).toBe(false)
  })

  it("handles featured as non-numeric", () => {
    expect(normalizeMarketplaceTemplate({ id: "t", name: "T", category: "g", author_id: "a", featured: "true" as any }).featured).toBe(false)
  })

  it("parses JSON string fields", () => {
    const raw = {
      id: "t", name: "T", category: "g", author_id: "a",
      tags: '["a","b","c"]',
      initial_blocks: '[{"type":"cover"}]',
    }
    const result = normalizeMarketplaceTemplate(raw)
    expect(result.tags).toEqual(["a", "b", "c"])
    expect((result.initialBlocks as unknown[])[0]).toEqual({ type: "cover" })
  })

  it("handles invalid JSON in string fields", () => {
    const raw = {
      id: "t", name: "T", category: "g", author_id: "a",
      tags: "{invalid",
    }
    const result = normalizeMarketplaceTemplate(raw)
    expect(result.tags).toEqual([])
  })

  it("handles null pdf_defaults and style_defaults", () => {
    const raw = {
      id: "t", name: "T", category: "g", author_id: "a",
      pdf_defaults: null,
      style_defaults: null,
    }
    const result = normalizeMarketplaceTemplate(raw)
    expect(result.pdfDefaults).toBeUndefined()
    expect(result.styleDefaults).toBeUndefined()
  })

  it("casts style_defaults with no validation", () => {
    const raw = {
      id: "t", name: "T", category: "g", author_id: "a",
      style_defaults: { cover: "minimal" },
    }
    const result = normalizeMarketplaceTemplate(raw)
    expect(result.styleDefaults).toEqual({ cover: "minimal" })
  })
})

describe("parseJsonField", () => {
  it("returns fallback for null", () => {
    expect(parseJsonField(null, [])).toEqual([])
  })

  it("returns fallback for undefined", () => {
    expect(parseJsonField(undefined, "default")).toBe("default")
  })

  it("parses JSON string", () => {
    expect(parseJsonField('{"a":1}', null)).toEqual({ a: 1 })
  })

  it("returns value as-is for objects", () => {
    const obj = { key: "val" }
    expect(parseJsonField(obj, null)).toBe(obj)
  })

  it("returns fallback for invalid JSON string", () => {
    expect(parseJsonField("not json", [])).toEqual([])
  })

  it("returns value as-is for non-string, non-null primitives", () => {
    const result = parseJsonField(42, 0)
    expect(result).toBe(42)
  })
})
