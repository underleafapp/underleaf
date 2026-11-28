import { describe, expect, it } from "vitest"
import { PUBLISHING_TEMPLATES } from "./publishing-templates"
import {
  applyNativeDocumentOperations,
  validateNativeDocumentState,
  type NativeDocumentState,
} from "./operations"

function state(input: unknown): NativeDocumentState {
  const result = validateNativeDocumentState(input)
  if (!result.success) throw new Error(result.error)
  return result.state
}

describe("native document operations", () => {
  it("keeps the document name and the printed front matter title in sync", () => {
    const initial = state({ content: [{ id: "p", type: "p", children: [{ text: "x" }] }], title: "Untitled document", publishing: { frontMatter: { title: "Old", abstract: "A" } }, variables: [] })
    const printed = applyNativeDocumentOperations(initial, [{ name: "setPublishing", args: { publishing: { frontMatter: { title: "New printed", abstract: "A" } } } }])
    expect(printed.success && printed.state.title).toBe("New printed")
    if (!printed.success) return
    const renamed = applyNativeDocumentOperations(printed.state, [{ name: "setTitle", args: { title: "Renamed" } }])
    expect(renamed.success && renamed.state.publishing.frontMatter).toEqual({ title: "Renamed", abstract: "A" })
    // A name the person chose is kept when only the printed title changes.
    const custom = state({ content: [{ id: "p", type: "p", children: [{ text: "x" }] }], title: "My file", publishing: { frontMatter: { title: "Old" } }, variables: [] })
    const kept = applyNativeDocumentOperations(custom, [{ name: "setPublishing", args: { publishing: { frontMatter: { title: "New" } } } }])
    expect(kept.success && kept.state.title).toBe("My file")
  })

  it("applies nested text, marks, links, list details, and metadata atomically without mutating input", () => {
    const initial = state({
      content: [
        { id: "paragraph", type: "p", children: [{ text: "Hello world" }] },
        { id: "list-item", type: "p", indent: 0, listStyleType: "disc", children: [{ text: "Task" }] },
      ],
      title: "Draft",
      publishing: {},
      variables: [],
    })
    const frozen = structuredClone(initial)
    const result = applyNativeDocumentOperations(initial, [
      { name: "setText", args: { nodeId: "paragraph", path: [0], text: "Hello world!" } },
      { name: "setTextMarks", args: { nodeId: "paragraph", path: [0], marks: { bold: true, italic: true } } },
      { name: "wrapTextInLink", args: { nodeId: "paragraph", path: [0], start: 6, end: 12, linkId: "link-1", url: "https://example.test" } },
      { name: "setElementProperties", args: { nodeId: "list-item", properties: { indent: 1, checked: true } } },
      { name: "setTitle", args: { title: "Final" } },
      { name: "setVariables", args: { variables: [{ key: "audience", value: "reviewers" }] } },
    ])

    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.state).toMatchObject({
      title: "Final",
      variables: [{ key: "audience", value: "reviewers" }],
      content: [
        { id: "paragraph", children: [
          { text: "Hello ", bold: true, italic: true },
          { id: "link-1", type: "a", url: "https://example.test", children: [{ text: "world!", bold: true, italic: true }] },
        ] },
        { id: "list-item", indent: 1, checked: true },
      ],
    })
    expect(initial).toEqual(frozen)
  })

  it("edits table cells, inserts/removes rows and columns, and preserves retained cell identities", () => {
    const initial = state({
      content: [{ id: "table", type: "table", children: [
        { id: "head-row", type: "tr", children: [
          { id: "head-1", type: "th", children: [{ text: "Name" }] },
        ] },
        { id: "data-row", type: "tr", children: [
          { id: "cell-1", type: "td", children: [{ text: "Ada" }] },
        ] },
      ] }],
      title: "Table",
      publishing: {},
      variables: [],
    })
    const result = applyNativeDocumentOperations(initial, [
      { name: "setTableCellContent", args: { tableId: "table", rowIndex: 1, cellIndex: 0, content: [{ text: "Grace" }] } },
      { name: "insertTableColumn", args: { tableId: "table", index: 1, cells: [
        { id: "head-2", type: "th", children: [{ text: "Team" }] },
        { id: "cell-2", type: "td", children: [{ text: "Compilers" }] },
      ] } },
      { name: "insertTableRow", args: { tableId: "table", index: 2, row: { id: "new-row", type: "tr", children: [
        { id: "new-cell-1", type: "td", children: [{ text: "Lin" }] },
        { id: "new-cell-2", type: "td", children: [{ text: "Languages" }] },
      ] } } },
      { name: "removeTableColumn", args: { tableId: "table", index: 0 } },
      { name: "removeTableRow", args: { tableId: "table", rowId: "new-row" } },
    ])

    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.state.content).toMatchObject([{ id: "table", children: [
      { id: "head-row", children: [{ id: "head-2", type: "th" }] },
      { id: "data-row", children: [{ id: "cell-2", type: "td", children: [{ text: "Compilers" }] }] },
    ] }])
    expect(result.state.content[0]?.id).toBe("table")
  })

  it("rejects unsupported properties, invalid media values, merged-cell column edits, and duplicate IDs", () => {
    const initial = state({
      content: [
        { id: "image", type: "img", url: "https://example.test/image.png", children: [{ text: "" }] },
        { id: "table", type: "table", children: [{ id: "row", type: "tr", children: [
          { id: "merged", type: "td", colSpan: 2, children: [{ text: "wide" }] },
        ] }] },
      ],
      title: "Draft",
      publishing: {},
      variables: [],
    })
    const unsupported = applyNativeDocumentOperations(initial, [
      { name: "setElementProperties", args: { nodeId: "image", properties: { arbitraryField: true } } },
    ])
    const invalidMedia = applyNativeDocumentOperations(initial, [
      { name: "setElementProperties", args: { nodeId: "image", properties: { url: "blob:temporary" } } },
    ])
    const mergedColumn = applyNativeDocumentOperations(initial, [
      { name: "removeTableColumn", args: { tableId: "table", index: 0 } },
    ])
    const duplicate = applyNativeDocumentOperations(initial, [
      { name: "insertNodes", args: { nodes: [{ id: "image", type: "p", children: [{ text: "collision" }] }] } },
    ])

    expect(unsupported.success).toBe(false)
    expect(invalidMedia.success).toBe(false)
    expect(mergedColumn.success).toBe(false)
    expect(duplicate.success).toBe(false)
  })

  it("rejects unknown operation arguments and unsafe links instead of silently ignoring them", () => {
    const initial = state({ content: [{ id: "paragraph", type: "p", children: [{ text: "Open" }] }], title: "Draft", publishing: {}, variables: [] })
    const extraArgument = applyNativeDocumentOperations(initial, [
      { name: "setTitle", args: { title: "Changed", ignored: true } },
    ])
    const unsafeLink = applyNativeDocumentOperations(initial, [
      { name: "wrapTextInLink", args: { nodeId: "paragraph", path: [0], start: 0, end: 4, linkId: "link", url: "javascript:alert(1)" } },
    ])

    expect(extraArgument).toMatchObject({ success: false, failedIndex: 0 })
    expect(unsafeLink).toMatchObject({ success: false, failedIndex: 0 })
    expect(initial.content[0]).toMatchObject({ children: [{ text: "Open" }] })
  })

  it("returns a failing operation index and never exposes a partially applied batch", () => {
    const initial = state({ content: [{ id: "p-1", type: "p", children: [{ text: "Before" }] }], title: "Draft", publishing: {}, variables: [] })
    const result = applyNativeDocumentOperations(initial, [
      { name: "setText", args: { nodeId: "p-1", path: [0], text: "Staged" } },
      { name: "setText", args: { nodeId: "missing", path: [0], text: "Rejected" } },
    ])

    expect(result).toMatchObject({ success: false, failedIndex: 1 })
    expect(initial.content[0]).toMatchObject({ children: [{ text: "Before" }] })
    expect(result).not.toHaveProperty("state")
  })

  it("replaces a full validated document state in one operation even beyond ordinary node batch sizes", () => {
    const initial = state({ content: [{ id: "old-node", type: "p", children: [{ text: "Old" }] }], title: "Old", publishing: {}, variables: [] })
    const replacement = {
      content: Array.from({ length: 250 }, (_, index) => ({ id: `new-${index}`, type: "p", children: [{ text: `Paragraph ${index}` }] })),
      title: "Imported document",
      publishing: { margin: "wide" },
      variables: [{ key: "source", value: "import" }],
    }
    const applied = applyNativeDocumentOperations(initial, [{ name: "replaceDocumentState", args: { state: replacement } }])

    expect(applied.success).toBe(true)
    if (!applied.success) return
    expect(applied.operations).toHaveLength(1)
    expect(applied.state.content).toHaveLength(250)
    expect(applied.state).toMatchObject({ title: "Imported document", publishing: { margin: "wide" }, variables: [{ key: "source", value: "import" }] })

    const invalid = applyNativeDocumentOperations(initial, [{ name: "replaceDocumentState", args: { state: { ...replacement, content: [replacement.content[0], replacement.content[0]] } } }])
    expect(invalid).toMatchObject({ success: false, failedIndex: 0 })
    expect(initial).toMatchObject({ title: "Old", content: [{ id: "old-node" }] })
  })

  it("replaces and removes nested elements by stable ID without mutating the source", () => {
    const initial = state({
      content: [{ id: "table", type: "table", children: [
        { id: "row", type: "tr", children: [
          { id: "cell", type: "td", children: [
            { id: "image", type: "img", url: "https://example.test/old.png", children: [{ text: "" }] },
            { id: "caption", type: "p", children: [{ text: "Figure" }] },
          ] },
        ] },
      ] }],
      title: "Nested media",
      publishing: {},
      variables: [],
    })
    const before = structuredClone(initial)
    const replaced = applyNativeDocumentOperations(initial, [
      { name: "replaceElement", args: { nodeId: "image", node: { id: "image", type: "img", url: "https://example.test/new.png", alt: "New image", children: [{ text: "" }] } } },
    ])
    const removed = applyNativeDocumentOperations(initial, [{ name: "removeElements", args: { nodeIds: ["image"] } }])

    expect(replaced.success).toBe(true)
    if (replaced.success) expect(replaced.state.content).toMatchObject([{ id: "table", children: [{ id: "row", children: [{ id: "cell", children: [
      { id: "image", url: "https://example.test/new.png", alt: "New image" },
      { id: "caption", type: "p", children: [{ text: "Figure" }] },
    ] }] }] }])
    expect(removed.success).toBe(true)
    if (removed.success) expect(removed.state.content).toMatchObject([{ id: "table", children: [{ id: "row", children: [{ id: "cell", children: [{ id: "caption", type: "p" }] }] }] }])
    expect(initial).toEqual(before)
  })

  it("keeps recursive edits from breaking table structure or replacing an element's identity", () => {
    const initial = state({
      content: [{ id: "table", type: "table", children: [{ id: "row", type: "tr", children: [
        { id: "cell", type: "td", children: [{ id: "image", type: "img", url: "https://example.test/image.png", children: [{ text: "" }] }] },
      ] }] }],
      title: "Table",
      publishing: {},
      variables: [],
    })
    const removeTableCell = applyNativeDocumentOperations(initial, [{ name: "removeElements", args: { nodeIds: ["cell"] } }])
    const replaceWithAnotherType = applyNativeDocumentOperations(initial, [{ name: "replaceElement", args: { nodeId: "image", node: { id: "image", type: "p", children: [{ text: "wrong type" }] } } }])
    const removeAncestorAndDescendant = applyNativeDocumentOperations(initial, [{ name: "removeElements", args: { nodeIds: ["table", "image"] } }])

    expect(removeTableCell).toMatchObject({ success: false, failedIndex: 0 })
    expect(replaceWithAnotherType).toMatchObject({ success: false, failedIndex: 0 })
    expect(removeAncestorAndDescendant).toMatchObject({ success: false, failedIndex: 0 })
    expect(initial.content).toMatchObject([{ id: "table", children: [{ id: "row", children: [{ id: "cell" }] }] }])
  })

  describe("setPublishing", () => {
    const base = () => state({ content: [{ id: "p", type: "p", children: [{ text: "x" }] }], title: "T", publishing: {}, variables: [] })
    const publishingOf = (state: NativeDocumentState, args: Record<string, unknown>) => {
      const result = applyNativeDocumentOperations(state, [{ name: "setPublishing", args: { publishing: args } }])
      if (!result.success) throw new Error(result.error)
      return result.state
    }

    it("names the field of invalid front matter", () => {
      for (const [frontMatter, message] of [
        [{ authors: [{ name: "A", orcid: "12" }] }, "publishing.frontMatter.authors.0.orcid: Use an ORCID iD"],
        [{ authors: [{ name: "A", email: "x" }] }, "publishing.frontMatter.authors.0.email: Use an e-mail"],
        [{ title: "x", extra: 1 }, "publishing.frontMatter: Unrecognized key"],
      ] as const) {
        const result = applyNativeDocumentOperations(base(), [{ name: "setPublishing", args: { publishing: { frontMatter } } }])
        expect(result).toMatchObject({ success: false, failedIndex: 0, error: expect.stringContaining(message) })
      }
    })

    it("turns heading numbering off with null, false or \"none\"", () => {
      for (const off of [null, false, "none"]) {
        const after = publishingOf(publishingOf(base(), { headingNumbering: "1.1", fontSize: 12 }), { headingNumbering: off }).publishing as Record<string, unknown>
        expect("headingNumbering" in after, String(off)).toBe(false)
        expect(after.fontSize).toBe(12)
      }
      const result = applyNativeDocumentOperations(base(), [{ name: "setPublishing", args: { publishing: { headingNumbering: "off" } } }])
      expect(result).toMatchObject({ success: false })
    })

    it("lets every template produce its own settings whatever template came before", () => {
      const settings = (id: string) => PUBLISHING_TEMPLATES.find((template) => template.id === id)!.publishing
      const keys = ["columns", "fontSize", "margin", "lineSpacing", "justify", "chapterBreaks", "headingNumbering"] as const
      const asJson = (value: unknown) => JSON.parse(JSON.stringify(value))
      for (const first of PUBLISHING_TEMPLATES) for (const second of PUBLISHING_TEMPLATES) {
        const after = publishingOf(publishingOf(base(), asJson(first.publishing)), asJson(second.publishing)).publishing as Record<string, unknown>
        const alone = publishingOf(base(), asJson(second.publishing)).publishing as Record<string, unknown>
        for (const key of keys) expect(after[key], `${first.id} then ${second.id}: ${key}`).toEqual(alone[key])
        expect(Object.values(after)).not.toContain(null)
        expect("headingNumbering" in after).toBe(second.id !== "article")
      }
      expect(publishingOf(publishingOf(base(), { frontMatter: { title: "Kept" }, headingNumbering: "I" }), asJson(settings("article"))).publishing).toMatchObject({ frontMatter: { title: "Kept" }, columns: 1 })
    })
  })
})
