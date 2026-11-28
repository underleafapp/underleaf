import { describe, expect, it } from "vitest"
import * as Y from "yjs"
import { createDocumentYDoc, readDocument, validateDocument } from "./document"
import { sampleDocument } from "./test-fixtures"

describe("live document model", () => {
  it("round trips every node family through Yjs", () => {
    const document = sampleDocument()
    const ydoc = createDocumentYDoc(document)
    const replica = new Y.Doc()
    Y.applyUpdate(replica, Y.encodeStateAsUpdate(ydoc))
    const back = readDocument(replica, document, document, document.updatedAt)
    expect(back).toEqual(document)
    expect(validateDocument(back).ok).toBe(true)
  })
})
