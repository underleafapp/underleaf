// @vitest-environment node
import { describe, it, expect } from "vitest"
import { onRequest } from "./health"

function ctx(opts: { APP_ENV?: string } = {}) {
  return {
    env: { APP_ENV: opts.APP_ENV },
    request: new Request("https://example.com/api/health"),
  } as any
}

describe("health", () => {
  it("returns ok status and the configured environment", async () => {
    const res = await onRequest(ctx({ APP_ENV: "production" }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.status).toBe("ok")
    expect(body.name).toBe("underleaf")
    expect(body.environment).toBe("production")
  })

  it("defaults to development when APP_ENV is unset", async () => {
    const res = await onRequest(ctx({}))
    const body = await res.json()
    expect(body.environment).toBe("development")
  })

  it("sets no-store cache header", async () => {
    const res = await onRequest(ctx({}))
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    expect(res.headers.get("Content-Type")).toContain("application/json")
  })
})
