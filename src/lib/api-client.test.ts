import { describe, expect, it, vi } from "vitest"

import { AppError } from "@underleaf/contracts/errors"
import { ApiError, apiRequest, apiRequestParsed } from "./api-client"
import { checkoutResponseSchema } from "@/contracts/api"

function response(body: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(body), { status, headers })
}

describe("api client transport", () => {
  it("returns exact binary font bytes without attempting JSON decoding", async () => {
    const bytes = new Uint8Array([0, 128, 255, 1])
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(bytes, { headers: { 'Content-Type': 'font/ttf' } }))
    const result = await apiRequest<ArrayBuffer>('/fonts/catalog/font.ttf', { fetchImpl, relative: true, responseType: 'arrayBuffer' })
    expect(new Uint8Array(result)).toEqual(bytes)
    expect(fetchImpl.mock.calls[0][0]).toBe('/fonts/catalog/font.ttf')
  })
  it("normalizes problem responses into AppError-compatible ApiErrors", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response(
      { error: "Version conflict", code: "VERSION_CONFLICT", details: { expected: 2 } },
      409,
      { "x-trace-id": "trace-1" },
    ))

    await expect(apiRequest("/api/drafts/d-1", { fetchImpl })).rejects.toMatchObject({
      name: "ApiError",
      code: "VERSION_CONFLICT",
      status: 409,
      traceId: "trace-1",
      retryable: false,
    })
    try {
      await apiRequest("/api/drafts/d-1", { fetchImpl })
    } catch (error) {
      expect(error).toBeInstanceOf(AppError)
      expect(error).toBeInstanceOf(ApiError)
    }
  })

  it("wraps network failures while preserving the original cause", async () => {
    const cause = new TypeError("offline")
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(cause)

    await expect(apiRequest("/api/usage/history", { fetchImpl })).rejects.toMatchObject({
      name: "ApiError",
      code: "NETWORK_ERROR",
      status: 0,
      retryable: true,
      message: "offline",
    })
  })

  it("validates successful endpoint bodies before returning them", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response({ session_id: "s-1" }))

    await expect(apiRequestParsed("/api/payments/create-checkout", checkoutResponseSchema, { fetchImpl }))
      .rejects.toMatchObject({ code: "MALFORMED_RESPONSE", status: 502 })
  })

  it("bounds a hung fetch and aborts its signal even when fetch ignores it", async () => {
    vi.useFakeTimers()
    try {
      const fetchImpl = vi.fn<typeof fetch>(() => new Promise(() => {}))
      const result = apiRequest("/api/drafts/A", { fetchImpl, timeoutMs: 100 })
      const assertion = expect(result).rejects.toMatchObject({ status: 408, code: "REQUEST_TIMEOUT", retryable: true })
      await vi.advanceTimersByTimeAsync(100)
      await assertion
      expect(fetchImpl.mock.calls[0][1]?.signal?.aborted).toBe(true)
    } finally { vi.useRealTimers() }
  })

  it("bounds a hung response body and honors external abort without a cooperative fetch", async () => {
    vi.useFakeTimers()
    try {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue({ ok: true, text: () => new Promise(() => {}) } as Response)
      const controller = new AbortController()
      const result = apiRequest("/api/drafts/A", { fetchImpl, timeoutMs: 100, signal: controller.signal })
      const assertion = expect(result).rejects.toMatchObject({ name: "AbortError" })
      controller.abort()
      await assertion
      const timeout = apiRequest("/api/drafts/A", { fetchImpl, timeoutMs: 100 })
      const timedAssertion = expect(timeout).rejects.toMatchObject({ status: 408 })
      await vi.advanceTimersByTimeAsync(100)
      await timedAssertion
    } finally { vi.useRealTimers() }
  })
})
