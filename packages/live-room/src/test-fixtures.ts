import type { UnderleafDocument } from "@underleaf/document-core/schema"

/** One document that exercises text marks, nested tables, math, charts, images and metadata. */
export function sampleDocument(overrides: Partial<UnderleafDocument> = {}): UnderleafDocument {
  return {
    version: 2,
    schemaRevision: 2,
    id: "doc-1",
    title: "Report",
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    publishing: { fontSize: 11 },
    variables: [{ key: "author", value: "Ada" }],
    content: [
      { id: "h1", type: "h1", children: [{ text: "Title" }] },
      { id: "p1", type: "p", children: [{ text: "Hello " }, { text: "world", bold: true }] },
      { id: "p2", type: "p", children: [{ text: "Second paragraph" }] },
      { id: "t1", type: "table", children: [{ id: "tr1", type: "tr", children: [{ id: "td1", type: "td", children: [{ id: "tp1", type: "p", children: [{ text: "cell" }] }] }] }] },
      { id: "eq1", type: "equation", texExpression: "a^2+b^2", children: [{ text: "" }] },
      { id: "img1", type: "img", url: "data:image/png;base64,iVBORw0KGgo=", children: [{ text: "" }] },
    ] as UnderleafDocument["content"],
    ...overrides,
  }
}
