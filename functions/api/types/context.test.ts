// @vitest-environment node
import { describe, expect, it, vi } from "vitest"
import { getLogger, getSessionPromise, getTraceId } from "./context"

describe("typed API context accessors", () => {
  it("reads logger, trace ID, and lazy session promise without casts", async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const session = Promise.resolve({ user: { id: "user-1" } } as never)
    const context = { data: { logger, traceId: "trace-1", sessionUser: session } } as never

    expect(getLogger(context)).toBe(logger)
    expect(getTraceId(context)).toBe("trace-1")
    expect(getSessionPromise(context)).toBe(session)
    await expect(getSessionPromise(context)).resolves.toEqual({ user: { id: "user-1" } })
  })

  it("uses a silent typed fallback when middleware is bypassed", () => {
    expect(getLogger({ data: {} })).toBe(getLogger({ data: {} }))
  })
})
