import type { AnyPluginConfig } from "platejs"

import { defineEditorFeature, type EditorFeatureDefinition } from "./editor-feature"
import {
  EDITOR_FEATURE_DESCRIPTORS,
  type EditorFeatureDescriptor,
  type EditorFeatureId,
} from "./editor-feature-descriptors"
import { getEditorFeatureManifest } from "./editor-feature-registry"

const EMPTY_SERIALIZERS = { markdown: false, html: false, docx: false, typst: false } as const
const EMPTY_CAPABILITIES = { editing: false, staticRendering: false, exportSerialization: false } as const

type EditorSurface = "interactive" | "static"

/** Runtime plugin bindings keyed by the descriptor vocabulary. */
export type SurfaceFeaturePluginBindings = Partial<
  Record<EditorFeatureId, readonly AnyPluginConfig[]>
>

function supportsSurface(
  descriptor: EditorFeatureDescriptor,
  surface: EditorSurface,
): boolean {
  return surface === "interactive" ? !descriptor.staticOnly : !descriptor.interactiveOnly
}

/** Bind one runtime plugin list to the canonical, pure feature manifest. */
export function defineSurfaceFeature(
  id: string,
  surface: EditorSurface,
  plugins: readonly AnyPluginConfig[],
): EditorFeatureDefinition {
  const manifest = getEditorFeatureManifest(id)
  if (!manifest) throw new Error(`Unknown editor feature: ${id}`)
  return defineEditorFeature({
    ...manifest,
    plugins: {
      interactive: surface === "interactive" ? plugins : [],
      static: surface === "static" ? plugins : [],
    },
    serializers: surface === "static" ? manifest.serializers : EMPTY_SERIALIZERS,
    capabilities: surface === "static"
      ? manifest.capabilities
      : { ...EMPTY_CAPABILITIES, editing: true },
  })
}

/**
 * Project one surface's runtime bindings through the canonical descriptor
 * order. Registries own only the package bindings; feature IDs, ordering, and
 * surface-only filtering live in `EDITOR_FEATURE_DESCRIPTORS`.
 */
export function createSurfaceFeatureRegistry(
  surface: EditorSurface,
  bindings: SurfaceFeaturePluginBindings,
): readonly EditorFeatureDefinition[] {
  const descriptors = EDITOR_FEATURE_DESCRIPTORS.filter((descriptor) => supportsSurface(descriptor, surface))
  const descriptorIds = new Set<string>(EDITOR_FEATURE_DESCRIPTORS.map((descriptor) => descriptor.id))
  const surfaceIds = new Set<string>(descriptors.map((descriptor) => descriptor.id))
  const providedIds = Object.keys(bindings)

  const unknownIds = providedIds.filter((id) => !descriptorIds.has(id))
  const unsupportedIds = providedIds.filter((id) => descriptorIds.has(id) && !surfaceIds.has(id))
  const missingIds = descriptors
    .map((descriptor) => descriptor.id)
    .filter((id) => bindings[id as EditorFeatureId] === undefined)

  if (unknownIds.length > 0 || unsupportedIds.length > 0 || missingIds.length > 0) {
    const errors = [
      unknownIds.length > 0 ? `unknown feature(s): ${unknownIds.join(", ")}` : undefined,
      unsupportedIds.length > 0 ? `unsupported on ${surface} surface: ${unsupportedIds.join(", ")}` : undefined,
      missingIds.length > 0 ? `missing ${surface} binding(s): ${missingIds.join(", ")}` : undefined,
    ].filter((error): error is string => Boolean(error))
    throw new Error(`Invalid ${surface} editor feature bindings (${errors.join("; ")})`)
  }

  return Object.freeze(descriptors.map((descriptor) =>
    defineSurfaceFeature(
      descriptor.id,
      surface,
      bindings[descriptor.id as EditorFeatureId]!,
    ),
  ))
}
