import { describe, expect, it, vi } from "vitest"

import { ApiError, apiRequest } from "./api-client"
import { createDraftApiClient } from "./draft-api-client"

const document = {
  version: 2 as const,
  schemaRevision: 2 as const,
  id: "draft-1",
  title: "Draft",
  content: [{ id: "p-1", type: "p" as const, children: [{ text: "Hello" }] }],
  variables: [],
  publishing: {},
  createdAt: "2025-01-01T00:00:00.000Z",
  updatedAt: "2025-01-01T00:00:00.000Z",
}

function jsonResponse(body: unknown, status = 200, traceId?: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: traceId ? { "content-type": "application/json", "x-trace-id": traceId } : { "content-type": "application/json" },
  })
}

describe("draft API client", () => {
  it("uses the shared URL, credentials, and typed save receipt", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ version: 4 }))
    const client = createDraftApiClient(apiRequest)

    await expect(client.save("draft/1", document, { fetchImpl })).resolves.toEqual({ version: 4 })

    const [url, init] = fetchImpl.mock.calls[0] ?? []
    expect(String(url)).toContain("/api/drafts/draft%2F1")
    expect(init).toMatchObject({ credentials: "same-origin", method: "PUT" })
    expect(init?.headers).toEqual({ "Content-Type": "application/json" })
  })

  it("decodes conflict problems with status, code, and trace id", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ error: "Version conflict", code: "VERSION_CONFLICT" }, 409, "trace-409"))
    const client = createDraftApiClient(apiRequest)

    const result = client.save("draft-1", document, { fetchImpl, keepalive: true })
    await expect(result).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      code: "VERSION_CONFLICT",
      traceId: "trace-409",
      message: "Version conflict",
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it("reports malformed success payloads as typed API errors", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ ok: true }))
    const client = createDraftApiClient(apiRequest)

    await expect(client.save("draft-1", document, { fetchImpl })).rejects.toMatchObject({
      status: 502,
      code: "MALFORMED_RESPONSE",
    })
  })

  it("decodes malformed error bodies without losing the HTTP status", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response("not-json", {
      status: 500,
      headers: { "x-trace-id": "trace-malformed" },
    }))
    const client = createDraftApiClient(apiRequest)

    await expect(client.load("draft-1", { fetchImpl })).rejects.toMatchObject({
      status: 500,
      traceId: "trace-malformed",
      message: "Request failed (500)",
    })
  })

  it("preserves abort errors and the request signal", async () => {
    const abortError = new DOMException("Aborted", "AbortError")
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(abortError)
    const controller = new AbortController()
    const client = createDraftApiClient(apiRequest)

    await expect(client.load("draft-1", { fetchImpl, signal: controller.signal })).rejects.toBe(abortError)
    expect(fetchImpl.mock.calls[0]?.[1]?.signal).toBe(controller.signal)
  })

  it("keeps page-hide saves to one keepalive attempt", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ error: "temporary" }, 503, "trace-503"))
    const client = createDraftApiClient(apiRequest)

    await expect(client.save("draft-1", document, { fetchImpl, keepalive: true })).rejects.toBeInstanceOf(ApiError)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({ keepalive: true })
  })

  it("aborts a retry backoff without starting another fetch", async () => {
    vi.useFakeTimers()
    try {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ error: "temporary" }, 503))
      const controller = new AbortController()
      const client = createDraftApiClient(apiRequest)
      const savePromise = client.save("draft-1", document, { fetchImpl, signal: controller.signal })

      await vi.advanceTimersByTimeAsync(0)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
      controller.abort()

      await expect(savePromise).rejects.toMatchObject({ name: "AbortError" })
      await vi.advanceTimersByTimeAsync(1_000)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
