// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { onRequest } from "./latest"

function bucket() {
  return { get: vi.fn() } as any
}

function manifest() {
  return {
    version: "1.2.3",
    notes: "Release",
    pub_date: "2024-01-01T00:00:00Z",
    platforms: { "darwin-aarch64": { url: "https://x/app.dmg", signature: "sig" } },
  }
}

function makeContext(b: R2Bucket) {
  return {
    request: new Request("https://example.com/updates/latest"),
    env: { RELEASES_BUCKET: b },
    data: {},
    params: {},
  } as any
}

describe("updates/latest", () => {
  it("returns 204 for OPTIONS", async () => {
    const b = bucket()
    const ctx = makeContext(b)
    ctx.request = new Request("https://example.com/updates/latest", { method: "OPTIONS" })
    const res = await onRequest(ctx)
    expect(res.status).toBe(204)
  })

  it("returns 404 when no manifest exists", async () => {
    const b = bucket()
    b.get.mockResolvedValue(null)
    const res = await onRequest(makeContext(b))
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toBe("No update manifest found")
  })

  it("returns the manifest when present", async () => {
    const b = bucket()
    const obj = { json: vi.fn().mockResolvedValue(manifest()) }
    b.get.mockResolvedValue(obj)
    const res = await onRequest(makeContext(b))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.version).toBe("1.2.3")
    expect(body.platforms["darwin-aarch64"].signature).toBe("sig")
  })

  it("returns 500 when R2 or parsing fails", async () => {
    const b = bucket()
    b.get.mockRejectedValue(new Error("R2 error"))
    const res = await onRequest(makeContext(b))
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe("Update check failed")
  })
})
