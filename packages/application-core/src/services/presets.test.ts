import { describe, expect, it, vi } from "vitest"
import { applyPublishingPreset, PUBLISHING_PRESETS } from "./presets"

describe("shared publishing presets", () => {
  it("applies a listed preset through a revision-checked native publishing operation", async () => {
    const result = { apiVersion: 1, ok: true, operationId: "preset-1" }
    const apply = vi.fn(async () => result)
    const outcome = await applyPublishingPreset({ apply }, {
      target: { kind: "local", path: "/project/draft.underleaf" },
      presetId: "wide",
      expectedRevision: { fileDigest: "sha256:file" },
      operationId: "preset-1",
    }, { source: "cli" })

    expect(PUBLISHING_PRESETS.map(preset => preset.id)).toEqual(["compact", "normal", "wide", "classic", "humanities", "report", "memo", "spec", "editorial"])
    expect(apply).toHaveBeenCalledWith({
      apiVersion: 1,
      operationId: "preset-1",
      target: { kind: "local", path: "/project/draft.underleaf" },
      expectedRevision: { fileDigest: "sha256:file" },
      operations: [{ name: "setPublishing", args: { publishing: { margin: "wide" } } }],
    }, { source: "cli" }, undefined)
    expect(outcome).toBe(result)
  })

  it("still applies a retired layout style an agent names, though it is not listed", async () => {
    const apply = vi.fn(async () => ({ apiVersion: 1, ok: true, operationId: "preset-2" }))
    await applyPublishingPreset({ apply }, {
      target: { kind: "local", path: "/project/paper.underleaf" },
      presetId: "conference",
      expectedRevision: { fileDigest: "sha256:file" },
      operationId: "preset-2",
    }, { source: "mcp" })
    expect(apply.mock.calls[0]![0]).toMatchObject({ operations: [{ name: "setPublishing", args: { publishing: { columns: 2, fontSize: 10 } } }] })
  })

  it("rejects unknown presets before dispatch", async () => {
    const apply = vi.fn()
    await expect(applyPublishingPreset({ apply }, {
      target: { kind: "local", path: "/project/doc.underleaf" },
      presetId: "academic",
      expectedRevision: { fileDigest: "a".repeat(64) },
      operationId: "preset-invalid",
    }, { source: "mcp" })).rejects.toMatchObject({ code: "INVALID_INPUT" })
    expect(apply).not.toHaveBeenCalled()
  })
})
