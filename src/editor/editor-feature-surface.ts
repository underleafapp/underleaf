import type { AnyPluginConfig } from "platejs"

import { defineEditorFeature, type EditorFeatureDefinition } from "./editor-feature"
import { getEditorFeatureManifest } from "./editor-feature-registry"

const EMPTY_SERIALIZERS = { markdown: false, html: false, docx: false, typst: false } as const
const EMPTY_CAPABILITIES = { editing: false, staticRendering: false, exportSerialization: false } as const

/** Bind one runtime plugin list to the canonical, pure feature manifest. */
export function defineSurfaceFeature(
  id: string,
  surface: "interactive" | "static",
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

