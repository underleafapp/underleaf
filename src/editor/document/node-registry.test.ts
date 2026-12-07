import { describe, expect, it } from "vitest"
import {
  CUSTOM_DOCUMENT_NODE_DEFINITIONS,
  CUSTOM_DOCUMENT_NODE_TYPES,
  createCustomDocumentNode,
  findCustomDocumentNodeDefinition,
  findCustomDocumentNodeDefinitionByMarkdownTag,
} from "@underleaf/document-export/custom-node-definitions"
import { INTERACTIVE_CUSTOM_NODE_REGISTRY } from "./interactive-node-registry"
import { STATIC_CUSTOM_NODE_REGISTRY } from "./static-node-registry"

describe("custom document definitions", () => {
  it("share one custom-node vocabulary across editor surfaces", () => {
    expect(CUSTOM_DOCUMENT_NODE_DEFINITIONS.map((node) => node.type)).toEqual(CUSTOM_DOCUMENT_NODE_TYPES)
    expect(INTERACTIVE_CUSTOM_NODE_REGISTRY.map((node) => node.type)).toEqual(CUSTOM_DOCUMENT_NODE_TYPES)
    expect(STATIC_CUSTOM_NODE_REGISTRY.map((node) => node.type)).toEqual(CUSTOM_DOCUMENT_NODE_TYPES)
    expect(INTERACTIVE_CUSTOM_NODE_REGISTRY.every((node) => node.editorKit.length > 0)).toBe(true)
    expect(STATIC_CUSTOM_NODE_REGISTRY.every((node) => node.staticKit.length > 0)).toBe(true)
  })

  it.each(CUSTOM_DOCUMENT_NODE_TYPES)("creates a canonical %s node", (type) => {
    const node = createCustomDocumentNode(type)
    const definition = findCustomDocumentNodeDefinition(type)
    expect(node.type).toBe(type)
    expect(node.children).toEqual([{ text: "" }])
    expect(findCustomDocumentNodeDefinitionByMarkdownTag(definition!.markdownTag)).toBe(definition)
  })
})
