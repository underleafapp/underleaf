import type { RuntimeDiscoveryPort } from "@underleaf/application-core/runtime"
import type { RuntimeJsonValue } from "@underleaf/application-core/runtime-workflows"
import { createCapabilityManifest } from "@underleaf/application-core/registry"
import { PUBLISHING_PRESETS } from "@underleaf/application-core/presets"
import { nativeElementSchemaDescription } from "@underleaf/document-core/schema"
import { FONT_CATALOG } from "@underleaf/document-export/fonts"

export function createDiscovery(): RuntimeDiscoveryPort {
  const capabilities: RuntimeDiscoveryPort["capabilities"] = request => createCapabilityManifest({ supportedTargets: request?.targetKinds ?? ["local"] })
  return {
    capabilities,
    operation: name => capabilities().operations.find(operation => operation.id === name) ?? null,
    async fonts() { return FONT_CATALOG.map(font => ({ id: font.id, label: font.family, metadata: { category: font.category } })) },
    async presets() { return PUBLISHING_PRESETS.map(preset => ({
      id: preset.id,
      label: preset.label,
      description: preset.description,
      metadata: {
        kind: "styleRef" in preset.publishing ? "style" : "margins",
        margin: String(preset.publishing.margin),
        ...("columns" in preset.publishing ? { columns: Number(preset.publishing.columns) } : {}),
      },
      example: { publishing: preset.publishing as RuntimeJsonValue },
    })) },
    async formats() { return ["pdf", "png", "html", "markdown", "docx", "latex", "web", "slides", "email"].map(id => ({ id, label: id === "latex" ? "LaTeX" : id === "web" ? "Web page" : id === "slides" ? "Slides" : id === "email" ? "Email" : id.toUpperCase() })) },
    nodeSchema: type => {
      const node = nativeElementSchemaDescription(type)
      if (!node) return null
      return {
        id: type,
        label: type,
        description: "Canonical V2 Plate element schema. Editable properties are the fields supported by setElementProperties; runtime validation applies additional semantic constraints.",
        schema: node.schema as RuntimeJsonValue,
        example: node.example as RuntimeJsonValue,
        editableProperties: node.editableProperties as RuntimeJsonValue,
        metadata: { documentVersion: 2 },
      }
    },
  }
}
