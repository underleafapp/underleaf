// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { onRequestGet, onRequestOptions } from "./[file]"

function bucket() {
  return { get: vi.fn() } as any
}

function makeContext(b: R2Bucket, file = "Underleaf_0.1.5_aarch64.dmg") {
  return {
    request: new Request(`https://example.com/updates/${file}`),
    env: { RELEASES_BUCKET: b },
    data: {},
    params: { file },
  } as any
}

describe("updates/[file]", () => {
  it("returns 204 for OPTIONS", async () => {
    const b = bucket()
    const ctx = makeContext(b)
    ctx.request = new Request("https://example.com/updates/x.dmg", { method: "OPTIONS" })
    const res = await onRequestOptions(ctx)
    expect(res.status).toBe(204)
  })

  it("returns 400 for invalid file names without touching R2", async () => {
    for (const bad of ["", "latest", "a/b", "../..", "a b", "a\\b", "*", "x?.dmg"]) {
      const b = bucket()
      const res = await onRequestGet(makeContext(b, bad))
      expect(res.status, `key: ${JSON.stringify(bad)}`).toBe(400)
      expect(b.get).not.toHaveBeenCalled()
    }
  })

  it("returns 404 when the object is missing", async () => {
    const b = bucket()
    b.get.mockResolvedValue(null)
    const res = await onRequestGet(makeContext(b))
    expect(res.status).toBe(404)
    const body = await res.json()
    expect(body.error).toBe("File not found")
  })

  it("streams the object with correct headers", async () => {
    const b = bucket()
    const obj = {
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("dmg-bytes"))
          controller.close()
        },
      }),
      httpMetadata: { contentType: "application/octet-stream" },
      size: 9,
    }
    b.get.mockResolvedValue(obj)
    const res = await onRequestGet(makeContext(b))
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Type")).toBe("application/octet-stream")
    expect(res.headers.get("Content-Length")).toBe("9")
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable")
    expect(await res.text()).toBe("dmg-bytes")
  })

  it("falls back to octet-stream when contentType metadata is missing", async () => {
    const b = bucket()
    b.get.mockResolvedValue({ body: "x", size: 1, httpMetadata: undefined })
    const res = await onRequestGet(makeContext(b))
    expect(res.headers.get("Content-Type")).toBe("application/octet-stream")
  })

  it("returns 500 when R2 fails", async () => {
    const b = bucket()
    b.get.mockRejectedValue(new Error("R2 error"))
    const res = await onRequestGet(makeContext(b))
    expect(res.status).toBe(500)
  })
})
