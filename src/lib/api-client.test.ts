import { describe, expect, it, vi } from "vitest"

import { AppError } from "@underleaf/contracts/errors"
import { ApiError, apiRequest, apiRequestParsed } from "./api-client"
import { checkoutResponseSchema } from "@/contracts/api"

function response(body: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(body), { status, headers })
}

describe("api client transport", () => {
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

    await expect(apiRequest("/api/sessions", { fetchImpl })).rejects.toMatchObject({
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
})
