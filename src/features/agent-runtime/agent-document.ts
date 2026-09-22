import {
  documentSnapshotV2Schema,
  type DocumentSnapshotV2,
} from "@/contracts/agent/protocol"
import {
  DOCUMENT_SNAPSHOT_DATA_SCHEMA,
} from "@/editor/document/schema"
import type { DocumentSnapshotData } from "@/editor/document/snapshot-repository"
import type { Value } from "platejs"
import type { PublishingSettings, VariableDefinition } from "@/contracts/document/schema"
import { migrateDocumentContent } from "@/editor/document/migration"

export interface AgentDocumentInput {
  content: Value
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
}

export interface EditorDocumentSnapshot extends AgentDocumentInput {}

/**
 * Convert the editor's validated persistence shape to the runtime-neutral
 * wire shape. Parsing here keeps request construction from relying on casts at
 * the transport boundary.
 */
export function toAgentDocumentSnapshot(document: AgentDocumentInput): DocumentSnapshotV2 {
  return documentSnapshotV2Schema.parse(document)
}

/**
 * Convert an agent response into the editor's validated persistence shape.
 * Agent payloads are untrusted even after the protocol envelope is decoded.
 */
export function toDocumentSnapshotData(snapshot: DocumentSnapshotV2): DocumentSnapshotData {
  return DOCUMENT_SNAPSHOT_DATA_SCHEMA.parse({
    content: snapshot.content,
    title: snapshot.title,
    publishing: snapshot.publishing,
    variables: snapshot.variables,
  })
}

/** Return a validated snapshot using the editor's Plate value type. */
export function toEditorDocumentSnapshot(snapshot: DocumentSnapshotV2): EditorDocumentSnapshot {
  const data = toDocumentSnapshotData(snapshot)
  return {
    content: migrateDocumentContent(data.content),
    title: data.title,
    publishing: data.publishing,
    variables: data.variables,
  }
}
