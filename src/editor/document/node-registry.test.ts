import { describe, expect, it } from "vitest"
import {
  CUSTOM_DOCUMENT_NODE_TYPES,
  CustomEditorKit,
  CustomStaticKit,
  DocumentNodeRegistry,
  createCustomDocumentNode,
} from "./node-registry"

describe("DocumentNodeRegistry", () => {
  it("is the single custom-node source for both editor kits", () => {
    expect(DocumentNodeRegistry.map((node) => node.type)).toEqual(CUSTOM_DOCUMENT_NODE_TYPES)
    expect(CustomEditorKit.length).toBe(DocumentNodeRegistry.reduce((total, node) => total + node.editorKit.length, 0))
    expect(CustomStaticKit.length).toBe(DocumentNodeRegistry.reduce((total, node) => total + node.staticKit.length, 0))
  })

  it.each(CUSTOM_DOCUMENT_NODE_TYPES)("creates a canonical %s node", (type) => {
    const node = createCustomDocumentNode(type)
    expect(node.type).toBe(type)
    expect(node.children).toEqual([{ text: "" }])
  })
})
