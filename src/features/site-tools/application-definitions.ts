import { CANONICAL_ELEMENT_TYPES } from "@/editor/document/schema"
import type { ApplicationDocumentFormat, ApplicationToolName } from "./application-types"

const exportFormats: ApplicationDocumentFormat[] = ["pdf", "underleaf", "markdown", "html", "typst", "docx"]

const plateNodeSchema = {
  anyOf: [
    {
      type: "object",
      properties: {
        id: { type: "string", minLength: 1 },
        type: { type: "string", enum: [...CANONICAL_ELEMENT_TYPES] },
        children: { type: "array", items: { $ref: "#/$defs/plateNode" } },
      },
      required: ["type", "children"],
      additionalProperties: true,
    },
    {
      type: "object",
      properties: { text: { type: "string" } },
      required: ["text"],
      additionalProperties: true,
    },
  ],
} as const

const documentIdSchema = { type: "string", minLength: 1, maxLength: 500 } as const

function definition(
  name: ApplicationToolName,
  description: string,
  inputSchema: Record<string, unknown>,
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean },
) {
  return { name, description, inputSchema, annotations }
}

/** WebMCP-compatible app workflow tools, separate from the live editor tools. */
export const APPLICATION_TOOL_DEFINITIONS = [
  definition(
    "listDocuments",
    "Search document metadata and return a bounded list of native documents. This does not load cloud content or replace the live editor state.",
    {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 200 },
        limit: { type: "integer", minimum: 1, maximum: 50 },
        offset: { type: "integer", minimum: 0 },
        includeTrashed: { type: "boolean" },
      },
      additionalProperties: false,
    },
    { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  ),
  definition(
    "createDocument",
    "Create a validated native UnderleafDocument V2 from optional title, publishing settings, variables, and recursive Plate content. operationId makes retries safe. The new document is opened by default after the current document's save barrier.",
    {
      type: "object",
      $defs: {
        plateNode: plateNodeSchema,
        contentElement: {
          type: "object",
          properties: {
            id: { type: "string", minLength: 1 },
            type: { type: "string", enum: [...CANONICAL_ELEMENT_TYPES] },
            children: { type: "array", items: { $ref: "#/$defs/plateNode" } },
          },
          required: ["type", "children"],
          additionalProperties: true,
        },
      },
      properties: {
        operationId: { type: "string", minLength: 1, maxLength: 128 },
        title: { type: "string", maxLength: 500 },
        content: { type: "array", maxItems: 10000, items: { $ref: "#/$defs/contentElement" } },
        publishing: { type: "object", additionalProperties: true },
        variables: {
          type: "array",
          maxItems: 200,
          items: {
            type: "object",
            properties: { key: { type: "string" }, value: { type: "string" } },
            required: ["key", "value"],
            additionalProperties: false,
          },
        },
        open: { type: "boolean" },
      },
      required: ["operationId"],
      additionalProperties: false,
    },
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  ),
  definition(
    "openDocument",
    "Save the current document through its normal barrier, then navigate to and confirm the requested document is loaded.",
    { type: "object", properties: { documentId: documentIdSchema }, required: ["documentId"], additionalProperties: false },
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  ),
  definition(
    "duplicateDocument",
    "Duplicate a native document using Underleaf's existing duplicate path, which includes current unsaved edits when the source is open. Opens the new copy by default.",
    {
      type: "object",
      properties: { documentId: documentIdSchema, open: { type: "boolean" } },
      required: ["documentId"],
      additionalProperties: false,
    },
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  ),
  definition(
    "saveDocument",
    "Save the current live native document through the normal save barrier. Supply the current documentId and revision from getDocumentContext; the save fails if either is stale.",
    {
      type: "object",
      properties: { documentId: documentIdSchema, expectedRevision: { type: "string", minLength: 1, maxLength: 1000 } },
      required: ["documentId", "expectedRevision"],
      additionalProperties: false,
    },
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  ),
  definition(
    "exportDocument",
    "Export the current live native document at the supplied documentId and revision. Returns the generated bytes as base64 (up to 8 MiB). Set download:true to initiate a browser download; otherwise no download is requested.",
    {
      type: "object",
      properties: {
        documentId: documentIdSchema,
        expectedRevision: { type: "string", minLength: 1, maxLength: 1000 },
        format: { type: "string", enum: exportFormats },
        download: { type: "boolean" },
      },
      required: ["documentId", "expectedRevision", "format"],
      additionalProperties: false,
    },
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  ),
  definition(
    "getUnderleafCapabilities",
    "Describe the persisted UnderleafDocument V2 schema, canonical native Plate node families, supported editor operations, and export formats.",
    { type: "object", properties: {}, additionalProperties: false },
    { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  ),
] as const

export const APPLICATION_TOOL_NAMES = APPLICATION_TOOL_DEFINITIONS.map((tool) => tool.name) as ApplicationToolName[]
