import { describe, expect, it, vi } from "vitest"
import { applyPublishingPreset, PUBLISHING_PRESETS } from "./presets"

describe("shared publishing presets", () => {
  it("applies a listed preset through a revision-checked native publishing operation", async () => {
    const result = { apiVersion: 1, ok: true, operationId: "preset-1" }
    const apply = vi.fn(async () => result)
    const outcome = await applyPublishingPreset({ apply }, {
      target: { kind: "cloud", profile: "personal", documentId: "draft-1" },
      presetId: "wide",
      expectedRevision: { revision: "sha256:revision", serverVersion: 7 },
      operationId: "preset-1",
    }, { source: "cli" })

    expect(PUBLISHING_PRESETS.map(preset => preset.id)).toEqual(["compact", "normal", "wide", "article", "conference", "thesis"])
    expect(apply).toHaveBeenCalledWith({
      apiVersion: 1,
      operationId: "preset-1",
      target: { kind: "cloud", profile: "personal", documentId: "draft-1" },
      expectedRevision: { revision: "sha256:revision", serverVersion: 7 },
      operations: [{ name: "setPublishing", args: { publishing: { margin: "wide" } } }],
    }, { source: "cli" }, undefined)
    expect(outcome).toBe(result)
  })

  it("rejects unknown presets and unsupported live-editor targets before dispatch", async () => {
    const apply = vi.fn()
    await expect(applyPublishingPreset({ apply }, {
      target: { kind: "local", path: "/project/doc.underleaf" },
      presetId: "academic",
      expectedRevision: { fileDigest: "a".repeat(64) },
      operationId: "preset-invalid",
    }, { source: "mcp" })).rejects.toMatchObject({ code: "INVALID_INPUT" })
    await expect(applyPublishingPreset({ apply }, {
      target: { kind: "live", connectionId: "tab-1", documentId: "draft-1" },
      presetId: "normal",
      expectedRevision: { revision: "revision" },
      operationId: "preset-live",
    }, { source: "mcp" })).rejects.toMatchObject({ code: "WRONG_TARGET" })
    expect(apply).not.toHaveBeenCalled()
  })
})
