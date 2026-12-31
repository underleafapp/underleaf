import { createPlateEditor, type PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import {
  createEmptyContent,
  CURRENT_DOCUMENT_SCHEMA_REVISION,
  CURRENT_DOCUMENT_VERSION,
  type UnderleafDocument,
} from "@underleaf/document-core/schema"

export type TestDocumentOverrides = Partial<Pick<
  UnderleafDocument,
  "id" | "title" | "content" | "variables" | "publishing" | "createdAt" | "updatedAt"
>>

/** A valid, deterministic V2 document for persistence and autosave tests. */
export function createTestDocument(overrides: TestDocumentOverrides = {}): UnderleafDocument {
  return {
    version: CURRENT_DOCUMENT_VERSION,
    schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
    id: "document-test",
    title: "Test document",
    content: [{ id: "paragraph-test", type: "p", children: [{ text: "" }] }],
    variables: [],
    publishing: {},
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  }
}

/** A typed Plate editor fixture for tests that need editor APIs or history. */
export function createTestEditor(value: Value = createEmptyContent("paragraph-test")): PlateEditor {
  return createPlateEditor({ value })
}
