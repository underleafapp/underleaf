import { describe, expect, it, vi } from "vitest"

// Keep this contract focused on registration/order. The editor feature graph
// reaches the same optional CSS-bearing packages as the characterization test.
vi.mock("@platejs/math", async () => {
  const { createSlatePlugin } = await import("platejs")
  const stub = (key: string) => createSlatePlugin({ key })
  return {
    BaseEquationPlugin: stub("equation"),
    BaseInlineEquationPlugin: stub("inline_equation"),
    MathRules: { markdown: () => [] },
  }
})

vi.mock("@platejs/math/react", async () => {
  const { createPlatePlugin } = await import("platejs/react")
  return {
    EquationPlugin: createPlatePlugin({ key: "equation" }),
    InlineEquationPlugin: createPlatePlugin({ key: "inline_equation" }),
    useEquationElement: () => undefined,
    useEquationInput: () => undefined,
  }
})

vi.mock("react-tweet", () => ({ Tweet: () => null, EmbeddedTweet: () => null }))

import { composeEditorKit } from "./editor-feature"
import { EDITOR_FEATURE_DESCRIPTORS } from "./editor-feature-descriptors"
import { INTERACTIVE_EDITOR_FEATURE_REGISTRY } from "./interactive-feature-registry"
import { STATIC_EDITOR_FEATURE_REGISTRY } from "./static-feature-registry"

const keys = (plugins: readonly unknown[]) => plugins.map((plugin) => {
  if (!plugin || typeof plugin !== "object" || !("key" in plugin)) return undefined
  return (plugin as { key?: unknown }).key
})

describe("editor feature registry", () => {
  it("binds each surface's features in descriptor order", () => {
    expect(INTERACTIVE_EDITOR_FEATURE_REGISTRY.map((feature) => feature.id)).toEqual(
      EDITOR_FEATURE_DESCRIPTORS.filter((feature) => !("staticOnly" in feature)).map((feature) => feature.id),
    )
    expect(STATIC_EDITOR_FEATURE_REGISTRY.map((feature) => feature.id)).toEqual(
      EDITOR_FEATURE_DESCRIPTORS.filter((feature) => !("interactiveOnly" in feature)).map((feature) => feature.id),
    )
  })

  it("preserves selection precedence and codec isolation", () => {
    const interactive = composeEditorKit(INTERACTIVE_EDITOR_FEATURE_REGISTRY, "interactive")
    const statics = composeEditorKit(STATIC_EDITOR_FEATURE_REGISTRY, "static")
    const interactiveKeys = keys(interactive)
    const staticKeys = keys(statics)
    const indexOf = (list: unknown[], key: string) => list.indexOf(key)

    expect(indexOf(interactiveKeys, "blockSelection")).toBeLessThan(indexOf(interactiveKeys, "table"))
    expect(indexOf(interactiveKeys, "blockSelection")).toBeLessThan(indexOf(interactiveKeys, "code_block"))
    expect(indexOf(interactiveKeys, "blockSelection")).toBeLessThan(indexOf(interactiveKeys, "column"))
    expect(staticKeys).not.toContain("blockSelection")
    expect(staticKeys).not.toContain("slash_command")
  })

  it("does not compose duplicate plugin keys", () => {
    const duplicateKeys = (plugins: readonly unknown[]) => {
      const seen = new Set<string>()
      return plugins
        .map((plugin) => (plugin && typeof plugin === "object" && "key" in plugin
          ? (plugin as { key?: unknown }).key
          : undefined))
        .filter((key): key is string => typeof key === "string")
        .filter((key) => seen.has(key))
    }

    expect(duplicateKeys(composeEditorKit(INTERACTIVE_EDITOR_FEATURE_REGISTRY, "interactive"))).toEqual([])
    expect(duplicateKeys(composeEditorKit(STATIC_EDITOR_FEATURE_REGISTRY, "static"))).toEqual([])
  })
})
