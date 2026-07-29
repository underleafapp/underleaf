import { describe, it, expect, beforeAll, afterAll } from "vitest"
import { Blob as NodeBlob } from "buffer"

const BASE = "http://127.0.0.1:8788/api"

describe("PUT /api/uploads/:key", () => {
  it("requires authentication", async () => {
    const res = await fetch(`${BASE}/uploads/test-key`, { method: "PUT" })
    expect(res.status).toBe(401)
  })

  it("requires x-upload-type header", async () => {
    const res = await fetch(`${BASE}/uploads/test-key`, {
      method: "PUT",
      headers: { "x-user-id": "user-1", "Content-Type": "image/png" },
      body: new Blob(["fake"]),
    })
    expect(res.status).toBe(400)
    const data = await res.json() as Record<string, unknown>
    expect(data.error).toContain("Invalid upload type")
  })

  it("validates content type is image", async () => {
    const res = await fetch(`${BASE}/uploads/test-key`, {
      method: "PUT",
      headers: { "x-user-id": "user-1", "Content-Type": "text/plain", "x-upload-type": "draft-image" },
      body: new Blob(["fake"]),
    })
    expect(res.status).toBe(400)
  })

  it("rejects files over 20MB", async () => {
    const largeBlob = new NodeBlob(["x".repeat(21 * 1024 * 1024)])
    const res = await fetch(`${BASE}/uploads/test-key`, {
      method: "PUT",
      headers: {
        "x-user-id": "user-1",
        "Content-Type": "image/png",
        "x-upload-type": "draft-image",
        "x-draft-id": "draft-1",
        "Content-Length": String(21 * 1024 * 1024),
      },
      body: largeBlob,
    })
    expect(res.status).toBe(413)
  })
})

describe("GET /api/uploads/:key", () => {
  it("requires type query param", async () => {
    const res = await fetch(`${BASE}/uploads/test-key`)
    expect(res.status).toBe(400)
  })

  it("returns 404 for non-existent upload", async () => {
    const res = await fetch(`${BASE}/uploads/non-existent?type=draft-image&uid=user-1&draftId=draft-1`)
    expect(res.status).toBe(404)
  })
})
