import type { AnyPluginConfig } from "platejs"

import type { CanonicalNodeType } from "./document/node-definition-registry"

export interface EditorFeatureCapabilities {
  editing: boolean
  staticRendering: boolean
  exportSerialization: boolean
}

export interface EditorFeatureSerializers {
  markdown: boolean
  html: boolean
  docx: boolean
  print: boolean
}

export interface EditorFeatureDefinition {
  id: string
  nodeTypes: readonly CanonicalNodeType[]
  plugins: {
    interactive: readonly AnyPluginConfig[]
    static: readonly AnyPluginConfig[]
  }
  serializers: EditorFeatureSerializers
  capabilities: EditorFeatureCapabilities
  /** Empty static registration is intentional for editor-only behavior. */
  interactiveOnly?: boolean
  /** Empty interactive registration is intentional for static-only codecs. */
  staticOnly?: boolean
}

export type EditorFeatureInput = Omit<EditorFeatureDefinition, "nodeTypes" | "serializers" | "capabilities"> & {
  nodeTypes?: readonly CanonicalNodeType[]
  serializers?: Partial<EditorFeatureSerializers>
  capabilities?: Partial<EditorFeatureCapabilities>
}

/**
 * Define one feature's interactive and static registrations together. The
 * helper is deliberately data-only: feature modules can use it without
 * importing React or a particular editor surface.
 */
export function defineEditorFeature<const T extends EditorFeatureInput>(
  input: T,
): EditorFeatureDefinition & T {
  const feature = {
    ...input,
    nodeTypes: Object.freeze([...(input.nodeTypes ?? [])]),
    plugins: Object.freeze({
      interactive: Object.freeze([...input.plugins.interactive]),
      static: Object.freeze([...input.plugins.static]),
    }),
    serializers: Object.freeze({
      markdown: input.serializers?.markdown ?? false,
      html: input.serializers?.html ?? false,
      docx: input.serializers?.docx ?? false,
      print: input.serializers?.print ?? false,
    }),
    capabilities: Object.freeze({
      editing: input.capabilities?.editing ?? input.plugins.interactive.length > 0,
      staticRendering: input.capabilities?.staticRendering ?? input.plugins.static.length > 0,
      exportSerialization: input.capabilities?.exportSerialization ?? Object.values(input.serializers ?? {}).some(Boolean),
    }),
  }
  return Object.freeze(feature) as EditorFeatureDefinition & T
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
