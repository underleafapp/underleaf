/**
 * Cloudflare Functions and the browser deliberately share the exact V2
 * persistence contract. Keep this file as the server-facing import surface so
 * API modules do not grow a second, drifting Zod schema.
 */
import {
  CONTENT_SCHEMA,
  DOCUMENT_SNAPSHOT_DATA_SCHEMA,
  PUBLISHING_SCHEMA,
  UNDERLEAF_DOCUMENT_SCHEMA,
  VARIABLE_SCHEMA,
  type DocumentContent,
  type PublishingSettings,
  type UnderleafDocument,
  type VariableDefinition,
} from "../../../src/contracts/document/schema"
import { migrateDocumentToCurrent } from "../../../src/editor/document/migration"

export const documentContentSchema = CONTENT_SCHEMA
export const publishingSchema = PUBLISHING_SCHEMA
export const variableSchema = VARIABLE_SCHEMA
export const underleafDocumentSchema = UNDERLEAF_DOCUMENT_SCHEMA
export const documentSnapshotDataSchema = DOCUMENT_SNAPSHOT_DATA_SCHEMA

export type { DocumentContent }
export type ServerDocument = UnderleafDocument
export type ServerPublishingSettings = PublishingSettings
export type ServerVariableDefinition = VariableDefinition

export function validateDocument(value: unknown): { success: true; data: ServerDocument } | { success: false; message: string } {
  const result = underleafDocumentSchema.safeParse(migrateDocumentToCurrent(value))
  return result.success
    ? result
    : { success: false, message: result.error.issues[0]?.message ?? "Invalid V2 document" }
}
