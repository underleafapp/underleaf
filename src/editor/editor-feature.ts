import type { AnyPluginConfig } from "platejs"

export interface EditorFeatureDefinition {
  id: string
  plugins: {
    interactive: readonly AnyPluginConfig[]
    static: readonly AnyPluginConfig[]
  }
}

export function composeEditorKit(
  features: readonly EditorFeatureDefinition[],
  surface: "interactive" | "static",
): AnyPluginConfig[] {
  const plugins = features.flatMap((feature) => feature.plugins[surface])
  const deduped: AnyPluginConfig[] = []
  const indexByKey = new Map<string, number>()

  for (const plugin of plugins) {
    const key = typeof plugin === "object" && plugin !== null && "key" in plugin
      ? (plugin as { key?: unknown }).key
      : undefined

    if (typeof key !== "string" || key.length === 0) {
      deduped.push(plugin)
      continue
    }

    const existingIndex = indexByKey.get(key)
    if (existingIndex === undefined) {
      indexByKey.set(key, deduped.length)
      deduped.push(plugin)
    } else {
      // Later feature bindings intentionally win: static components, for
      // example, are attached by the feature-specific base kit.
      deduped[existingIndex] = plugin
    }
  }

  return deduped
}
