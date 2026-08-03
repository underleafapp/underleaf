// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest"
import { ingestToAxiom } from "./axiom"

describe("ingestToAxiom", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("returns false for empty events", async () => {
    const result = await ingestToAxiom("logs", "token", [])
    expect(result).toBe(false)
  })

  it("posts events to the Axiom ingest endpoint", async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response("ok", { status: 200 }))
    vi.stubGlobal("fetch", mockFetch)
    const events = [{ _time: new Date().toISOString(), message: "hello" }]
    const result = await ingestToAxiom("logs", "secret", events, "https://custom.axiom")
    expect(result).toBe(true)
    expect(mockFetch).toHaveBeenCalledWith(
      "https://custom.axiom/v1/ingest/logs",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer secret" }),
        body: expect.any(String),
      }),
    )
  })

  it("uses the default Axiom API when no apiUrl given", async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response("ok", { status: 200 }))
    vi.stubGlobal("fetch", mockFetch)
    await ingestToAxiom("logs", "secret", [{ _time: "t", message: "x" }])
    expect(mockFetch).toHaveBeenCalledWith(expect.stringContaining("api.axiom.co/v1/ingest/logs"), expect.anything())
  })

  it("returns false when the response is not ok", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("error", { status: 500 })))
    const result = await ingestToAxiom("logs", "secret", [{ _time: "t", message: "x" }])
    expect(result).toBe(false)
  })

  it("returns false on network error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network")))
    const result = await ingestToAxiom("logs", "secret", [{ _time: "t" }])
    expect(result).toBe(false)
  })

  it("substitutes a fallback event when one event is unserializable", async () => {
    const mockFetch = vi.fn().mockResolvedValue(new Response("ok", { status: 200 }))
    vi.stubGlobal("fetch", mockFetch)
    const good = { _time: "t1", message: "good" }
    const bad: Record<string, unknown> = { _time: "t2", message: "bad" }
    bad.self = bad
    const result = await ingestToAxiom("logs", "secret", [good, bad])
    expect(result).toBe(true)
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const body = JSON.parse((mockFetch.mock.calls[0][1] as RequestInit).body as string) as Array<Record<string, unknown>>
    expect(body).toHaveLength(2)
    expect(body[0]).toEqual(good)
    expect(body[1].message).toContain("unserializable")
    expect(body[1]._time).toBe("t2")
  })
})
