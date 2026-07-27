import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import {
  saveCustomTemplate,
  loadCustomTemplates,
  deleteCustomTemplate,
} from "./template-storage"
import type { TemplateDefinition } from "@/types/template"

function makeTemplate(id: string, overrides: Partial<TemplateDefinition> = {}): TemplateDefinition {
  return {
    id,
    name: `Template ${id}`,
    description: `Description for ${id}`,
    icon: "📄",
    category: "custom",
    initialBlocks: [{ type: "section", overrides: { heading: "Section", content: "" } }],
    ...overrides,
  }
}

let fetchSpy: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchSpy = vi.fn()
  vi.stubGlobal("fetch", fetchSpy)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function mockFetchOnce(status: number, body: unknown) {
  fetchSpy.mockResolvedValueOnce({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response)
}

describe("template-storage", () => {
  describe("saveCustomTemplate", () => {
    it("sends POST request with template data", async () => {
      mockFetchOnce(200, { success: true })
      const t = makeTemplate("custom-1")
      await saveCustomTemplate(t)
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      const [url, req] = fetchSpy.mock.calls[0]
      expect(url).toContain("/api/templates")
      expect(req.method).toBe("POST")
      const body = JSON.parse(req.body)
      expect(body.id).toBe("custom-1")
      expect(body.name).toBe("Template custom-1")
      expect(body.initialBlocks).toEqual(t.initialBlocks)
    })

    it("throws on server error", async () => {
      mockFetchOnce(500, { error: "Server error" })
      await expect(saveCustomTemplate(makeTemplate("fail"))).rejects.toThrow("Server error")
    })
  })

  describe("loadCustomTemplates", () => {
    it("returns parsed templates", async () => {
      mockFetchOnce(200, {
        templates: [
          { id: "a", name: "A", description: "Desc", icon: "📄", category: "custom", initialBlocks: [] },
        ],
      })
      const loaded = await loadCustomTemplates()
      expect(loaded).toHaveLength(1)
      expect(loaded[0].id).toBe("a")
      expect(loaded[0].name).toBe("A")
    })

    it("returns empty array when no templates", async () => {
      mockFetchOnce(200, { templates: [] })
      expect(await loadCustomTemplates()).toEqual([])
    })

    it("throws on server error", async () => {
      mockFetchOnce(500, { error: "Server error" })
      await expect(loadCustomTemplates()).rejects.toThrow("Server error")
    })
  })

  describe("deleteCustomTemplate", () => {
    it("sends DELETE request", async () => {
      mockFetchOnce(200, { success: true })
      await deleteCustomTemplate("del-me")
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      const [url, req] = fetchSpy.mock.calls[0]
      expect(url).toContain("/api/templates/del-me")
      expect(req.method).toBe("DELETE")
    })

    it("does not throw on 404", async () => {
      mockFetchOnce(404, { error: "Not found" })
      await expect(deleteCustomTemplate("nonexistent")).resolves.not.toThrow()
    })

    it("throws on other server errors", async () => {
      mockFetchOnce(500, { error: "Server error" })
      await expect(deleteCustomTemplate("fail")).rejects.toThrow("Server error")
    })
  })
})
