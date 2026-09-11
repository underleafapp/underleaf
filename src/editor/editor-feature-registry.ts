import {
  NODE_DEFINITION_REGISTRY,
  type CanonicalNodeType,
} from "./document/node-definition-registry"

export interface EditorFeatureManifest {
  id: string
  nodeTypes: readonly CanonicalNodeType[]
  serializers: {
    markdown: boolean
    html: boolean
    docx: boolean
    typst: boolean
  }
  capabilities: {
    editing: boolean
    staticRendering: boolean
    exportSerialization: boolean
  }
  interactiveOnly?: boolean
  staticOnly?: boolean
}

const STATIC_SERIALIZERS = Object.freeze({ markdown: true, html: true, docx: true, typst: true })
const NODE_CAPABILITIES = Object.freeze({ editing: true, staticRendering: true, exportSerialization: true })

function nodeTypesForFeature(id: string): CanonicalNodeType[] {
  return NODE_DEFINITION_REGISTRY
    .filter((definition) => definition.plugin.feature === id)
    .map((definition) => definition.type)
}

function nodeFeature(id: string): EditorFeatureManifest {
  return Object.freeze({
    id,
    nodeTypes: Object.freeze(nodeTypesForFeature(id)),
    serializers: STATIC_SERIALIZERS,
    capabilities: NODE_CAPABILITIES,
  })
}

function runtimeFeature(
  id: string,
  options: { interactiveOnly?: boolean; staticOnly?: boolean } = {},
): EditorFeatureManifest {
  return Object.freeze({
    id,
    nodeTypes: Object.freeze([]),
    serializers: options.staticOnly ? STATIC_SERIALIZERS : Object.freeze({ markdown: false, html: false, docx: false, typst: false }),
    capabilities: Object.freeze({
      editing: !options.staticOnly,
      staticRendering: Boolean(options.staticOnly),
      exportSerialization: Boolean(options.staticOnly),
    }),
    ...(options.interactiveOnly ? { interactiveOnly: true } : {}),
    ...(options.staticOnly ? { staticOnly: true } : {}),
  })
}

/**
 * Pure feature order and metadata. Runtime plugin modules are deliberately
 * absent so importing the manifest cannot pull a browser editor into Worker
 * or schema consumers, and so interactive/static registries cannot cycle.
 */
export const EDITOR_FEATURE_MANIFESTS: readonly EditorFeatureManifest[] = Object.freeze([
  runtimeFeature("block-selection", { interactiveOnly: true }),
  runtimeFeature("history", { interactiveOnly: true }),

  nodeFeature("basic-blocks"),
  nodeFeature("code-block"),
  nodeFeature("table"),
  nodeFeature("toggle"),
  nodeFeature("toc"),
  nodeFeature("media"),
  nodeFeature("callout"),
  nodeFeature("column"),
  nodeFeature("math"),
  nodeFeature("date"),
  nodeFeature("link"),
  nodeFeature("page-break"),
  nodeFeature("custom:mermaid"),
  nodeFeature("custom:drawing"),
  nodeFeature("custom:barchart"),

  runtimeFeature("basic-marks"),
  runtimeFeature("font"),
  nodeFeature("list"),
  runtimeFeature("align"),
  runtimeFeature("line-height"),
  runtimeFeature("indent", { interactiveOnly: true }),
  runtimeFeature("slash", { interactiveOnly: true }),
  runtimeFeature("autoformat", { interactiveOnly: true }),
  runtimeFeature("dnd", { interactiveOnly: true }),
  runtimeFeature("exit-break", { interactiveOnly: true }),
  runtimeFeature("trailing-block", { interactiveOnly: true }),
  runtimeFeature("markdown", { staticOnly: true }),
  nodeFeature("footnote"),
  runtimeFeature("floating-toolbar", { interactiveOnly: true }),
])

/** Compatibility name for callers that need the ordered feature manifest. */
export const EDITOR_FEATURE_REGISTRY = EDITOR_FEATURE_MANIFESTS

const manifestsById = new Map(EDITOR_FEATURE_MANIFESTS.map((manifest) => [manifest.id, manifest]))

export function getEditorFeatureManifest(id: string): EditorFeatureManifest | undefined {
  return manifestsById.get(id)
}

export type EditorFeatureParityIssue = {
  code: "duplicate-feature" | "missing-feature" | "unknown-feature" | "duplicate-node" | "missing-surface"
  id: string
  message: string
}

type FeatureRegistration = {
  id: string
  nodeTypes: readonly CanonicalNodeType[]
  plugins?: { interactive: readonly unknown[]; static: readonly unknown[] }
  interactiveOnly?: boolean
  staticOnly?: boolean
}

/** Contract for canonical node ownership and explicit surface registration. */
export function findEditorFeatureParityIssues(
  features: readonly FeatureRegistration[] = EDITOR_FEATURE_MANIFESTS,
): EditorFeatureParityIssue[] {
  const issues: EditorFeatureParityIssue[] = []
  const canonicalByType = new Map(NODE_DEFINITION_REGISTRY.map((definition) => [definition.type, definition.plugin.feature]))
  const seenFeatures = new Set<string>()
  const seenNodes = new Set<string>()

  for (const feature of features) {
    if (seenFeatures.has(feature.id)) {
      issues.push({ code: "duplicate-feature", id: feature.id, message: `Duplicate editor feature: ${feature.id}` })
      continue
    }
    seenFeatures.add(feature.id)
    for (const type of feature.nodeTypes) {
      const owner = canonicalByType.get(type)
      if (!owner || owner !== feature.id) {
        issues.push({ code: "unknown-feature", id: feature.id, message: `${feature.id} does not own canonical node ${type}` })
        continue
      }
      if (seenNodes.has(type)) issues.push({ code: "duplicate-node", id: type, message: `Node ${type} is registered by multiple editor features` })
      seenNodes.add(type)
    }
    if (feature.plugins && feature.nodeTypes.length > 0 && feature.plugins.interactive.length === 0) {
      issues.push({ code: "missing-surface", id: feature.id, message: `${feature.id} has canonical nodes but no interactive plugins` })
    }
    if (feature.plugins && feature.nodeTypes.length > 0 && feature.plugins.static.length === 0) {
      issues.push({ code: "missing-surface", id: feature.id, message: `${feature.id} has canonical nodes but no static plugins` })
    }
    if (feature.plugins && feature.interactiveOnly && feature.plugins.static.length > 0) {
      issues.push({ code: "missing-surface", id: feature.id, message: `${feature.id} is marked interactive-only but has static plugins` })
    }
    if (feature.plugins && feature.staticOnly && feature.plugins.interactive.length > 0) {
      issues.push({ code: "missing-surface", id: feature.id, message: `${feature.id} is marked static-only but has interactive plugins` })
    }
  }

  for (const [type, owner] of canonicalByType) {
    if (!seenFeatures.has(owner)) issues.push({ code: "missing-feature", id: owner, message: `No editor feature registered for canonical node ${type}` })
    if (!seenNodes.has(type)) issues.push({ code: "missing-feature", id: type, message: `Canonical node ${type} is not assigned to an editor feature` })
  }
  return issues
}
