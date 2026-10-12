import { afterEach, describe, expect, it, vi } from "vitest"
import { parseArguments } from "../arguments"
import { connectCodex } from "./connect"

afterEach(() => vi.unstubAllEnvs())

describe("Codex MCP connection", () => {
  it("checks one named server through Codex's structured configuration command", async () => {
    const run = vi.fn(async () => ({
      stdout: JSON.stringify({ name: "underleaf", enabled: true, transport: { type: "stdio", command: "/opt/underleaf" } }),
    }))

    await expect(connectCodex(parseArguments(["connect", "codex", "--check"]), run)).resolves.toEqual({
      name: "underleaf",
      configured: true,
    })
    expect(run).toHaveBeenCalledWith(["mcp", "get", "underleaf", "--json"])
  })

  it("reports a missing Underleaf server and rejects malformed structured output", async () => {
    const missing = Object.assign(new Error("No server"), { code: "CODEX_MCP_NOT_FOUND" })
    await expect(connectCodex(parseArguments(["connect", "codex", "--check"]), async () => { throw missing }))
      .resolves.toEqual({ name: "underleaf", configured: false })
    await expect(connectCodex(parseArguments(["connect", "codex", "--check"]), async () => ({ stdout: "underleaf configured" })))
      .rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" })
  })

  it("registers the absolute running executable unless explicitly overridden", async () => {
    vi.stubEnv("UNDERLEAF_EXECUTABLE", "./dist/underleaf")
    const run = vi.fn(async () => ({ stdout: "" }))
    await connectCodex(parseArguments(["connect", "codex", "--root", "./project"]), run)

    expect(run).toHaveBeenCalledWith([
      "mcp", "add", "underleaf", "--", expect.stringMatching(/^\//), "mcp", "serve", "--root", expect.stringMatching(/^\//),
    ])
  })

  it("registers installed launchers as Node plus an absolute JavaScript entry for Windows compatibility", async () => {
    vi.stubEnv("UNDERLEAF_EXECUTABLE", "")
    vi.stubEnv("UNDERLEAF_MCP_COMMAND", "/opt/underleaf/node.exe")
    vi.stubEnv("UNDERLEAF_MCP_ENTRY", "/opt/underleaf/lib/launcher.js")
    const run = vi.fn(async () => ({ stdout: "" }))
    await connectCodex(parseArguments(["connect", "codex"]), run)

    expect(run).toHaveBeenCalledWith([
      "mcp", "add", "underleaf", "--", "/opt/underleaf/node.exe", "/opt/underleaf/lib/launcher.js", "mcp", "serve", "--root", expect.stringMatching(/^\//),
    ])
  })

  it("can register Codex with the integrated live browser bridge", async () => {
    vi.stubEnv("UNDERLEAF_EXECUTABLE", "/opt/underleaf/underleaf")
    const run = vi.fn(async () => ({ stdout: "" }))
    await expect(connectCodex(parseArguments(["connect", "codex", "--live"]), run)).resolves.toMatchObject({
      name: "underleaf",
      configured: true,
      live: true,
    })
    expect(run).toHaveBeenCalledWith([
      "mcp", "add", "underleaf", "--", "/opt/underleaf/underleaf", "mcp", "serve", "--root", expect.stringMatching(/^\//), "--live",
    ])
  })
})
