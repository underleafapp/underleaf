import { describe, it, expect, beforeAll, afterEach, afterAll } from "vitest"
import { setupServer } from "msw/node"
import { http, HttpResponse } from "msw"
import { handlers, testDb } from "@/test/msw-handlers"

const server = setupServer(...handlers)

beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }))
afterEach(() => { server.resetHandlers(); testDb.reset() })
afterAll(() => server.close())

describe("Draft API Endpoints", () => {
  it("POST /api/drafts creates a new draft", async () => {
    testDb.currentUserId = "creator"
    const res = await fetch("/api/drafts", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": "creator" },
      body: JSON.stringify({ title: "New Draft" }),
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    const data = await res.json() as any
    expect(data.id).toBeTruthy()
    expect(data.title).toBe("New Draft")
    expect(testDb.drafts.has(data.id)).toBe(true)
  })

  it("GET /api/drafts lists drafts for the user", async () => {
    testDb.currentUserId = "list-user"
    testDb.drafts.set("d1", { id: "d1", title: "D1", blocks: [], selectedId: null, pdfOptions: {} as any, template: "blank", updatedAt: 100, version: 1, userId: "list-user" })
    testDb.drafts.set("d2", { id: "d2", title: "D2", blocks: [], selectedId: null, pdfOptions: {} as any, template: "blank", updatedAt: 200, version: 1, userId: "list-user" })

    const res = await fetch("/api/drafts", {
      headers: { "x-user-id": "list-user" },
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    const data = await res.json() as any
    expect(data.drafts).toHaveLength(2)
    expect(data.drafts[0].title).toBe("D2") // sorted by updatedAt desc
  })

  it("GET /api/drafts/:id returns draft details", async () => {
    testDb.currentUserId = "detail-user"
    testDb.drafts.set("detail-draft", {
      id: "detail-draft", title: "Detail Draft", blocks: [{ id: "b1", type: "section", data: {} }],
      selectedId: "b1", pdfOptions: {} as any, template: "blank", updatedAt: Date.now(), version: 1, userId: "detail-user",
    })

    const res = await fetch("/api/drafts/detail-draft", {
      headers: { "x-user-id": "detail-user" },
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    const data = await res.json() as any
    expect(data.title).toBe("Detail Draft")
    expect(data.blocks).toHaveLength(1)
  })

  it("GET /api/drafts/:id returns 404 for non-existent draft", async () => {
    const res = await fetch("/api/drafts/non-existent", {
      headers: { "x-user-id": "ghost" },
      credentials: "same-origin",
    })
    expect(res.status).toBe(404)
  })

  it("PUT /api/drafts/:id saves draft updates", async () => {
    testDb.currentUserId = "updater"
    testDb.drafts.set("update-draft", {
      id: "update-draft", title: "Before", blocks: [], selectedId: null, pdfOptions: {} as any,
      template: "blank", updatedAt: 100, version: 1, userId: "updater",
    })

    const res = await fetch("/api/drafts/update-draft", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-user-id": "updater" },
      body: JSON.stringify({
        title: "After", pdfOptions: {} as any, blocks: [{ id: "b1", type: "section", data: {} }],
        selectedId: "b1", updatedAt: Date.now(),
      }),
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)

    const draft = testDb.drafts.get("update-draft")
    expect(draft!.title).toBe("After")
    expect(draft!.version).toBe(2)
  })

  it("PUT /api/drafts/:id returns 403 for unauthorized access", async () => {
    testDb.currentUserId = "owner"
    testDb.drafts.set("protected-draft", {
      id: "protected-draft", title: "Mine", blocks: [], selectedId: null, pdfOptions: {} as any,
      template: "blank", updatedAt: 100, version: 1, userId: "owner",
    })
    testDb.currentUserId = "intruder"

    const res = await fetch("/api/drafts/protected-draft", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-user-id": "intruder" },
      body: JSON.stringify({ title: "Hacked", pdfOptions: {} as any, blocks: [], selectedId: null, updatedAt: Date.now() }),
      credentials: "same-origin",
    })
    expect(res.status).toBe(403)
  })

  it("DELETE /api/drafts/:id removes draft", async () => {
    testDb.currentUserId = "deleter"
    testDb.drafts.set("delete-me", {
      id: "delete-me", title: "Delete Me", blocks: [], selectedId: null, pdfOptions: {} as any,
      template: "blank", updatedAt: 100, version: 1, userId: "deleter",
    })

    const res = await fetch("/api/drafts/delete-me", {
      method: "DELETE",
      headers: { "x-user-id": "deleter" },
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    expect(testDb.drafts.has("delete-me")).toBe(false)
  })

  it("GET /api/payments/subscription returns plan info", async () => {
    const res = await fetch("/api/payments/subscription", { credentials: "same-origin" })
    expect(res.ok).toBe(true)
    const data = await res.json() as any
    expect(data).toHaveProperty("subscription")
  })

  it("POST /api/exports/docx returns a blob", async () => {
    const res = await fetch("/api/exports/docx", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Test" }),
      credentials: "same-origin",
    })
    expect(res.ok).toBe(true)
    expect(res.headers.get("Content-Type")).toContain("vnd.openxmlformats")
  })

  it("GET /api/exports/download-check returns availability", async () => {
    const res = await fetch("/api/exports/download-check", { credentials: "same-origin" })
    expect(res.ok).toBe(true)
    const data = await res.json() as any
    expect(data.available).toBe(true)
    expect(data.remaining).toBeGreaterThan(0)
  })
})
