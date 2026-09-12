// @vitest-environment node
import { describe, expect, it } from "vitest"
import { createApiTestApp } from "../testing"

describe("native telemetry handlers", () => {
  it("serves health through the Hono handler", async () => {
    const api = createApiTestApp()
    const response = await api.request("https://example.test/api/health")
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ status: "ok", name: "underleaf" })
  })

  it("validates telemetry bodies before the logging use case", async () => {
    const api = createApiTestApp()
    const invalid = await api.request("https://example.test/api/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ events: [] }),
    })
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toMatchObject({ code: "INVALID_REQUEST" })

    const valid = await api.request("https://example.test/api/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ events: [{ level: "info", message: "hello", context: { route: "/" } }] }),
    })
    expect(valid.status).toBe(200)
    expect(await valid.json()).toEqual({ ok: true })
  })
})
