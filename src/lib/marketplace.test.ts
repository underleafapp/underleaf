import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  normalizeMarketplaceTemplate,
  parseJsonField,
  listMarketplaceTemplates,
  getMarketplaceTemplate,
  publishMarketplaceTemplate,
  deleteMarketplaceTemplate,
  toggleUpvote,
} from "./marketplace"

vi.mock("@/lib/utils", () => ({
  getUserId: () => "test-user-id",
}))

vi.mock("@/lib/api-url", () => ({
  getApiUrl: (path: string) => `https://api.example.com${path}`,
}))

function mockFetch(status: number, body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn().mockResolvedValue(body),
    catch: vi.fn(),
  })
}

describe("parseJsonField", () => {
  it("returns fallback for null", () => {
    expect(parseJsonField(null, [])).toEqual([])
  })

  it("returns fallback for undefined", () => {
    expect(parseJsonField(undefined, "default")).toBe("default")
  })

  it("parses JSON string", () => {
    expect(parseJsonField('{"a":1}', {})).toEqual({ a: 1 })
  })

  it("returns fallback for invalid JSON string", () => {
    expect(parseJsonField("not-json", [])).toEqual([])
  })

  it("passes through non-string non-null values", () => {
    expect(parseJsonField({ a: 1 }, null)).toEqual({ a: 1 })
    expect(parseJsonField([1, 2], [])).toEqual([1, 2])
  })
})

describe("normalizeMarketplaceTemplate", () => {
  it("converts snake_case fields to camelCase", () => {
    const raw = {
      id: "tmpl-1",
      name: "Test Template",
      description: "A test",
      category: "report",
      icon: "file-text",
      initial_blocks: "[]",
      pdf_defaults: null,
      style_defaults: null,
      preamble: "// preamble",
      tags: '["test"]',
      featured: 1,
      upvotes: 5,
      usage_count: 10,
      author_id: "author-1",
      author_name: "Alice",
      author_avatar: null,
      created_at: "2024-01-01",
      updated_at: "2024-06-01",
    }
    const result = normalizeMarketplaceTemplate(raw)
    expect(result.id).toBe("tmpl-1")
    expect(result.name).toBe("Test Template")
    expect(result.featured).toBe(true)
    expect(result.upvotes).toBe(5)
    expect(result.usageCount).toBe(10)
    expect(result.author!.id).toBe("author-1")
    expect(result.author!.name).toBe("Alice")
    expect(result.author!.avatar).toBeNull()
    expect(result.createdAt).toBe("2024-01-01")
    expect(result.updatedAt).toBe("2024-06-01")
  })

  it("handles missing optional fields", () => {
    const raw = { id: "t1", name: "Minimal", category: "blank", author_id: "a1" }
    const result = normalizeMarketplaceTemplate(raw)
    expect(result.description).toBe("")
    expect(result.icon).toBeUndefined()
    expect(result.initialBlocks).toEqual([])
    expect(result.tags).toEqual([])
    expect(result.featured).toBe(false)
    expect(result.upvotes).toBe(0)
    expect(result.usageCount).toBe(0)
    expect(result.author!.name).toBe("Anonymous")
    expect(result.createdAt).toBeUndefined()
  })
})

describe("listMarketplaceTemplates", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch(200, {
      templates: [{ id: "t1", name: "T1", category: "report", author_id: "a1" }],
      nextCursor: null,
    }))
  })

  it("returns templates and nextCursor", async () => {
    const result = await listMarketplaceTemplates()
    expect(result.templates).toHaveLength(1)
    expect(result.templates[0].id).toBe("t1")
    expect(result.nextCursor).toBeNull()
  })

  it("sends category and sort params", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ templates: [], nextCursor: null }),
    })
    vi.stubGlobal("fetch", fetchSpy)

    await listMarketplaceTemplates({ category: "report", sort: "upvotes" })

    const url = fetchSpy.mock.calls[0][0]
    expect(url).toContain("category=report")
    expect(url).toContain("sort=upvotes")
  })

  it("throws on non-ok response", async () => {
    vi.stubGlobal("fetch", mockFetch(500, { error: "Server error" }))
    await expect(listMarketplaceTemplates()).rejects.toThrow("Server error")
  })

  it("throws generic error when no error body", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: vi.fn().mockRejectedValue(new Error("parse failed")),
    }))
    await expect(listMarketplaceTemplates()).rejects.toThrow("Failed to load marketplace templates (403)")
  })
})

describe("getMarketplaceTemplate", () => {
  it("returns template with upvote status", async () => {
    vi.stubGlobal("fetch", mockFetch(200, {
      template: { id: "t1", name: "T1", category: "blank", author_id: "a1" },
      hasUpvoted: true,
    }))
    const result = await getMarketplaceTemplate("t1")
    expect(result.hasUpvoted).toBe(true)
    expect(result.template.id).toBe("t1")
  })

  it("throws 404 specifically", async () => {
    vi.stubGlobal("fetch", mockFetch(404, {}))
    await expect(getMarketplaceTemplate("missing")).rejects.toThrow("not found")
  })

  it("throws generic error for other failures", async () => {
    vi.stubGlobal("fetch", mockFetch(500, {}))
    await expect(getMarketplaceTemplate("t1")).rejects.toThrow("Failed to load template")
  })
})

describe("publishMarketplaceTemplate", () => {
  const template = {
    id: "t1",
    name: "Test",
    description: "Desc",
    category: "report" as const,
    icon: "icon",
    initialBlocks: [],
    pdfDefaults: undefined,
    styleDefaults: undefined,
    preamble: "",
    tags: [],
    featured: false,
    upvotes: 0,
    usageCount: 0,
    author: { id: "a1", name: "A", avatar: null },
  }

  it("sends POST with template data", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, json: vi.fn().mockResolvedValue({}) })
    vi.stubGlobal("fetch", fetchSpy)
    await publishMarketplaceTemplate(template)
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.example.com/api/templates/marketplace",
      expect.objectContaining({ method: "POST" }),
    )
  })

  it("throws Premium error on 403", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      json: vi.fn().mockResolvedValue({ error: "Premium required" }),
    }))
    await expect(publishMarketplaceTemplate(template)).rejects.toThrow("Premium")
  })

  it("throws generic on other errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: vi.fn().mockResolvedValue({ error: "Bad request" }),
    }))
    await expect(publishMarketplaceTemplate(template)).rejects.toThrow("Bad request")
  })
})

describe("deleteMarketplaceTemplate", () => {
  it("sends DELETE request", async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal("fetch", fetchSpy)
    await deleteMarketplaceTemplate("t1")
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.example.com/api/templates/marketplace/t1",
      expect.objectContaining({ method: "DELETE" }),
    )
  })

  it("does not throw on 404", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 404 }))
    await expect(deleteMarketplaceTemplate("t1")).resolves.toBeUndefined()
  })
})

describe("toggleUpvote", () => {
  it("returns upvote status", async () => {
    vi.stubGlobal("fetch", mockFetch(200, { upvoted: true, upvotes: 6 }))
    const result = await toggleUpvote("t1")
    expect(result.upvoted).toBe(true)
    expect(result.upvotes).toBe(6)
  })

  it("throws on failure", async () => {
    vi.stubGlobal("fetch", mockFetch(500, {}))
    await expect(toggleUpvote("t1")).rejects.toThrow("Failed to toggle upvote")
  })
})
