import { homedir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { parseArguments } from "../arguments"
import { connectClaude, connectCodex, type SkillStore } from "./connect"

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

describe("Claude Code MCP connection", () => {
  function memorySkills(): SkillStore & { content?: string } {
    const store: SkillStore & { content?: string } = {
      install: async (content) => { store.content = content; return "/home/.claude/skills/underleaf/SKILL.md" },
      remove: async () => { delete store.content },
      installed: async () => store.content !== undefined,
    }
    return store
  }

  it("registers at user scope, replacing an earlier entry, and installs the skill", async () => {
    vi.stubEnv("UNDERLEAF_EXECUTABLE", "/opt/underleaf/underleaf")
    const run = vi.fn(async () => ({ stdout: "" }))
    const skills = memorySkills()
    await expect(connectClaude(parseArguments(["connect", "claude", "--root", "~/Documents"]), run, skills)).resolves.toEqual({
      name: "underleaf",
      configured: true,
      scope: "user",
      rootPath: join(homedir(), "Documents"),
      skillPath: "/home/.claude/skills/underleaf/SKILL.md",
    })
    expect(run).toHaveBeenNthCalledWith(1, ["mcp", "remove", "underleaf", "--scope", "user"])
    expect(run).toHaveBeenNthCalledWith(2, [
      "mcp", "add", "--scope", "user", "underleaf", "--", "/opt/underleaf/underleaf", "mcp", "serve", "--root", join(homedir(), "Documents"),
    ])
    expect(skills.content).toMatch(/^---\nname: underleaf\n/)
  })

  it("skips the skill on request", async () => {
    vi.stubEnv("UNDERLEAF_EXECUTABLE", "/opt/underleaf/underleaf")
    const skills = memorySkills()
    const result = await connectClaude(parseArguments(["connect", "claude", "--no-skill"]), async () => ({ stdout: "" }), skills)
    expect(result).not.toHaveProperty("skillPath")
    expect(skills.content).toBeUndefined()
  })

  it("warns when an existing registration only covers one project", async () => {
    const run = vi.fn(async () => ({ stdout: "underleaf:\n  Scope: Local config (private to you in this project)\n" }))
    await expect(connectClaude(parseArguments(["connect", "claude", "--check"]), run, memorySkills())).resolves.toMatchObject({
      configured: true,
      scope: "local",
      skillInstalled: false,
      warning: expect.stringContaining("connect claude"),
    })
  })

  it("names the missing executable instead of a generic not-found error", async () => {
    vi.stubEnv("PATH", "/nonexistent")
    await expect(connectClaude(parseArguments(["connect", "claude", "--check"]))).rejects.toMatchObject({
      code: "CAPABILITY_UNAVAILABLE",
      message: expect.stringContaining("'claude' command was not found"),
    })
    await expect(connectCodex(parseArguments(["connect", "codex", "--check"]))).rejects.toMatchObject({
      message: expect.stringContaining("'codex' command was not found"),
    })
  })
})
