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
import {
  EDITOR_FEATURE_MANIFESTS,
  findEditorFeatureParityIssues,
} from "./editor-feature-registry"
import { INTERACTIVE_EDITOR_FEATURE_REGISTRY } from "./interactive-feature-registry"
import { STATIC_EDITOR_FEATURE_REGISTRY } from "./static-feature-registry"

const keys = (plugins: readonly unknown[]) => plugins.map((plugin) => {
  if (!plugin || typeof plugin !== "object" || !("key" in plugin)) return undefined
  return (plugin as { key?: unknown }).key
})

describe("editor feature registry", () => {
  it("derives manifest order from the runtime-neutral descriptor list", () => {
    expect(EDITOR_FEATURE_MANIFESTS.map((feature) => feature.id)).toEqual(
      EDITOR_FEATURE_DESCRIPTORS.map((feature) => feature.id),
    )
  })

  it("covers every canonical node on both runtime surfaces", () => {
    const interactiveById = new Map(INTERACTIVE_EDITOR_FEATURE_REGISTRY.map((feature) => [feature.id, feature]))
    const staticById = new Map(STATIC_EDITOR_FEATURE_REGISTRY.map((feature) => [feature.id, feature]))
    const combined = EDITOR_FEATURE_MANIFESTS.map((manifest) => ({
      ...manifest,
      plugins: {
        interactive: interactiveById.get(manifest.id)?.plugins.interactive ?? [],
        static: staticById.get(manifest.id)?.plugins.static ?? [],
      },
    }))

    expect(findEditorFeatureParityIssues(combined)).toEqual([])
    expect([...interactiveById.keys()]).toEqual(
      EDITOR_FEATURE_MANIFESTS.filter((manifest) => !manifest.staticOnly).map((manifest) => manifest.id),
    )
    expect([...staticById.keys()]).toEqual(
      EDITOR_FEATURE_MANIFESTS.filter((manifest) => !manifest.interactiveOnly).map((manifest) => manifest.id),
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
    expect(interactiveKeys).not.toContain("markdown")
    expect(staticKeys).toContain("markdown")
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

  it("detects a missing feature or node registration in a copied surface", () => {
    const withoutTable = INTERACTIVE_EDITOR_FEATURE_REGISTRY.filter((feature) => feature.id !== "table")
    const issues = findEditorFeatureParityIssues(withoutTable)
    expect(issues.some((issue) => issue.code === "missing-feature" && issue.id === "table")).toBe(true)
  })
})
