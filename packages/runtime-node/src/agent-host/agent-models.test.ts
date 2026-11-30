import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { agentModels, pickModel } from "./agent-models"

let home: string
beforeEach(async () => { home = await mkdtemp(path.join(tmpdir(), "underleaf-models-")) })
afterEach(async () => { await rm(home, { recursive: true, force: true }) })

const levels = (...efforts: string[]) => efforts.map((effort) => ({ effort, description: `${effort} thinking` }))

describe("agentModels", () => {
  it("lists Claude's aliases and names the configured default", async () => {
    await mkdir(path.join(home, ".claude"))
    await writeFile(path.join(home, ".claude", "settings.json"), JSON.stringify({ model: "opus" }))
    const models = await agentModels("claude", { HOME: home })
    expect(models.map((model) => model.id)).toEqual(["default", "opus", "sonnet", "haiku"])
    expect(models[0]?.description).toBe("Your Claude setting: Opus")
    expect((await agentModels("claude", { HOME: path.join(home, "missing") }))[0]?.description).toBe("Whatever Claude is set to")
  })

  it("reads Codex's listed models in its own order, with each model's thinking levels", async () => {
    const codex = path.join(home, ".codex")
    await mkdir(codex)
    await writeFile(path.join(codex, "models_cache.json"), JSON.stringify({ models: [
      { slug: "gpt-b", display_name: "GPT-B", description: "Second", visibility: "list", priority: 3, supported_reasoning_levels: levels("low", "high") },
      { slug: "hidden", display_name: "Hidden", visibility: "hide", priority: 1, supported_reasoning_levels: levels("low") },
      { slug: "gpt-a", display_name: "GPT-A", description: "First", visibility: "list", priority: 2, supported_reasoning_levels: levels("low", "medium", "xhigh") },
    ] }))
    await writeFile(path.join(codex, "config.toml"), 'model = "gpt-b"\nmodel_reasoning_effort = "high"\n\n[mcp_servers.x]\nmodel = "nope"\n')
    const models = await agentModels("codex", { CODEX_HOME: codex })
    expect(models.map((model) => model.id)).toEqual(["default", "gpt-a", "gpt-b"])
    expect(models[0]).toMatchObject({ description: "Your Codex setting: GPT-B" })
    expect(models[0]?.efforts?.map((effort) => effort.id)).toEqual(["default", "low", "high"])
    expect(models[0]?.efforts?.[0]?.description).toBe("Your Codex setting: High")
    expect(models[1]?.efforts?.map((effort) => effort.label)).toEqual(["Default", "Low", "Medium", "Extra high"])
  })

  it("offers Codex's default with common thinking levels before it has a model list", async () => {
    const models = await agentModels("codex", { CODEX_HOME: path.join(home, "none") })
    expect(models).toHaveLength(1)
    expect(models[0]?.efforts?.map((effort) => effort.id)).toEqual(["default", "low", "medium", "high"])
  })
})

describe("pickModel", () => {
  const models = [
    { id: "default", label: "Default", description: "", efforts: [{ id: "default", label: "Default", description: "" }, { id: "low", label: "Low", description: "" }] },
    { id: "gpt-a", label: "GPT-A", description: "", efforts: [{ id: "default", label: "Default", description: "" }, { id: "xhigh", label: "Extra high", description: "" }] },
  ]

  it("passes only a model and effort the agent lists", () => {
    expect(pickModel(models, "gpt-a", "xhigh")).toEqual({ model: "gpt-a", effort: "xhigh" })
    expect(pickModel(models, "gpt-a", "low")).toEqual({ model: "gpt-a" })
    expect(pickModel(models, "default", "low")).toEqual({ effort: "low" })
    expect(pickModel(models, "gone", "default")).toEqual({})
    expect(pickModel(models, undefined, undefined)).toEqual({})
  })
})
