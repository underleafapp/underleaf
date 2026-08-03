// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"
import { onRequest } from "./_middleware"

vi.mock("./utils/logger", () => ({
  Logger: vi.fn().mockImplementation(() => ({
    traceId: vi.fn().mockReturnThis(),
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    startSpan: vi.fn(() => ({ spanId: "test-span-id" })),
    endSpan: vi.fn(),
  })),
}))

vi.mock("./utils/trace", () => ({
  generateTraceId: vi.fn(() => "a".repeat(32)),
  parseTraceparent: vi.fn(),
  formatTraceparent: vi.fn(() => "00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01"),
}))

import * as trace from "./utils/trace"
import { Logger } from "./utils/logger"

function makeContext(overrides: Record<string, unknown> = {}) {
  return {
    request: new Request("https://example.com/api/test"),
    env: { APP_ENV: "test", AXIOM_DATASET: "test-logs", AXIOM_API_TOKEN: "test-token" },
    data: {},
    waitUntil: vi.fn(),
    next: vi.fn().mockResolvedValue(new Response("OK", { status: 200 })),
    ...overrides,
  } as any
}

describe("onRequest", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(trace.parseTraceparent).mockReset()
    vi.mocked(trace.generateTraceId).mockClear()
  })

  it("calls next and returns response", async () => {
    const ctx = makeContext()
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe("OK")
  })

  it("sets x-trace-id and traceparent headers", async () => {
    const ctx = makeContext()
    const response = await onRequest(ctx)
    expect(response.headers.get("x-trace-id")).toBeTruthy()
    expect(response.headers.get("traceparent")).toBeTruthy()
  })

  it("uses incoming traceparent when present", async () => {
    vi.mocked(trace.parseTraceparent).mockReturnValue({
      traceId: "incoming-trace-id-0123456789",
      parentSpanId: "parent-span-id-01",
    })
    const ctx = makeContext({
      request: new Request("https://example.com/api/test", {
        headers: { traceparent: "00-incoming-trace-id-0123456789-parent-span-id-01" },
      }),
    })
    await onRequest(ctx)
    expect(trace.parseTraceparent).toHaveBeenCalledWith("00-incoming-trace-id-0123456789-parent-span-id-01")
  })

  it("generates trace ID when no incoming traceparent", async () => {
    vi.mocked(trace.parseTraceparent).mockReturnValue(null)
    const ctx = makeContext()
    await onRequest(ctx)
    expect(trace.generateTraceId).toHaveBeenCalled()
  })

  it("handles malformed traceparent", async () => {
    vi.mocked(trace.parseTraceparent).mockReturnValue(null)
    const ctx = makeContext({
      request: new Request("https://example.com/api/test", {
        headers: { traceparent: "invalid" },
      }),
    })
    await onRequest(ctx)
    expect(trace.generateTraceId).toHaveBeenCalled()
  })

  it("sets request context data", async () => {
    const ctx = makeContext()
    await onRequest(ctx)
    expect(ctx.data.logger).toBeDefined()
    expect(ctx.data.traceId).toBeDefined()
  })

  it("computes dataset name for production", async () => {
    const ctx = makeContext({
      env: { APP_ENV: "production", AXIOM_DATASET: "underleaf-logs" },
    })
    await onRequest(ctx)
    expect(Logger).toHaveBeenCalledWith(expect.objectContaining({ dataset: "underleaf-logs" }))
  })

  it("computes dataset name for custom environments", async () => {
    const ctx = makeContext({
      env: { APP_ENV: "staging", AXIOM_DATASET: "underleaf-logs" },
    })
    await onRequest(ctx)
    expect(Logger).toHaveBeenCalledWith(expect.objectContaining({ dataset: "underleaf-logs-staging" }))
  })

  it("defaults the dataset for development", async () => {
    const ctx = makeContext({ env: {} as any })
    await onRequest(ctx)
    expect(Logger).toHaveBeenCalledWith(expect.objectContaining({ dataset: "underleaf-logs", environment: "development" }))
  })

  it("runs error logging when next throws", async () => {
    const ctx = makeContext({
      next: vi.fn().mockRejectedValue(new Error("Handler error")),
    })
    await expect(onRequest(ctx)).rejects.toThrow("Handler error")
    const loggerInstance = ctx.data.logger as any
    expect(loggerInstance.error).toHaveBeenCalledWith("request error", expect.objectContaining({ error: expect.any(Error) }))
    expect(loggerInstance.endSpan).toHaveBeenCalledWith("error", expect.anything())
  })

  it("captures request context headers onto the logger", async () => {
    const ctx = makeContext({
      request: new Request("https://example.com/api/test", {
        headers: {
          "cf-ray": "ray-abc",
          "user-agent": "TestUA",
          "CF-Connecting-IP": "1.2.3.4",
        },
      }),
    })
    await onRequest(ctx)
    expect(Logger).toHaveBeenCalledWith(expect.objectContaining({
      request: expect.objectContaining({
        method: "GET",
        cfRay: "ray-abc",
        userAgent: "TestUA",
        ip: "1.2.3.4",
      }),
    }))
  })

  it("preserves response status text", async () => {
    const ctx = makeContext({
      next: vi.fn().mockResolvedValue(new Response("Not Found", { status: 404, statusText: "Not Found" })),
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(404)
    expect(response.statusText).toBe("Not Found")
  })

  it("handles missing env vars gracefully", async () => {
    const ctx = makeContext({
      env: {} as any,
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
  })

  it("uses defaults for AXIOM_DATASET", async () => {
    const ctx = makeContext({
      env: { APP_ENV: "production" } as any,
    })
    const response = await onRequest(ctx)
    expect(response.status).toBe(200)
  })

  it("tracks request duration and completion status", async () => {
    const ctx = makeContext()
    await onRequest(ctx)
    const loggerInstance = ctx.data.logger
    expect(loggerInstance.info).toHaveBeenCalledWith("request completed", expect.objectContaining({ statusCode: 200 }))
    expect(loggerInstance.endSpan).toHaveBeenCalledWith("ok", expect.objectContaining({ "http.status_code": 200 }))
  })

  it("marks the root span as error for 4xx responses", async () => {
    const ctx = makeContext({
      next: vi.fn().mockResolvedValue(new Response("nope", { status: 404 })),
    })
    await onRequest(ctx)
    expect(ctx.data.logger.endSpan).toHaveBeenCalledWith("error", expect.objectContaining({ "http.status_code": 404 }))
  })
})
