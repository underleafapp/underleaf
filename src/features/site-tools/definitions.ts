const elementNodeSchema = {
  type: "object",
  properties: {
    id: { type: "string", minLength: 1 },
    type: { type: "string", minLength: 1 },
    children: { type: "array", items: {} },
  },
  required: ["id", "type", "children"],
  additionalProperties: true,
} as const

const operationSchemas = [
  { name: "insertNodes", args: { type: "object", properties: { nodes: { type: "array", items: elementNodeSchema, minItems: 1, maxItems: 100 }, beforeId: { type: "string" }, afterId: { type: "string" } }, required: ["nodes"], additionalProperties: false } },
  { name: "replaceNode", args: { type: "object", properties: { nodeId: { type: "string", minLength: 1 }, node: elementNodeSchema }, required: ["nodeId", "node"], additionalProperties: false } },
  { name: "removeNodes", args: { type: "object", properties: { nodeIds: { type: "array", items: { type: "string", minLength: 1 }, minItems: 1, maxItems: 100 } }, required: ["nodeIds"], additionalProperties: false } },
  { name: "moveNodes", args: { type: "object", properties: { nodeIds: { type: "array", items: { type: "string", minLength: 1 }, minItems: 1, maxItems: 100 }, beforeId: { type: "string" }, afterId: { type: "string" } }, required: ["nodeIds"], additionalProperties: false } },
  { name: "setTitle", args: { type: "object", properties: { title: { type: "string", maxLength: 500 } }, required: ["title"], additionalProperties: false } },
  { name: "setPublishing", args: { type: "object", properties: { publishing: { type: "object", properties: { pageNumbers: { type: "boolean" }, pageNumberStart: { type: "integer" }, pageNumberOffset: { type: "integer" }, header: { type: "boolean" }, footer: { type: "boolean" }, margin: { type: "string", enum: ["compact", "normal", "wide"] }, paperSize: { type: "string" }, fontFamily: { type: "string" }, fontSize: { type: "number", exclusiveMinimum: 0 }, lineSpacing: { type: "number", exclusiveMinimum: 0 }, justify: { type: "boolean" }, headingNumbering: { type: "string" }, coverPage: { type: "object" }, frontMatter: { type: "object" } }, additionalProperties: true } }, required: ["publishing"], additionalProperties: false } },
  { name: "setVariables", args: { type: "object", properties: { variables: { type: "array", maxItems: 200, items: { type: "object", properties: { key: { type: "string" }, value: { type: "string" } }, required: ["key", "value"], additionalProperties: false } } }, required: ["variables"], additionalProperties: false } },
] as const

const operationItemSchemas = operationSchemas.map(({ name, args }) => ({
  type: "object",
  properties: { name: { const: name }, args },
  required: ["name", "args"],
  additionalProperties: false,
}))

/** WebMCP-compatible input schemas and side-effect annotations for the live page. */
export const DOCUMENT_TOOL_DEFINITIONS = [
  {
    name: "getDocumentContext",
    description: "Read the current open document identity, revision, compact native node manifest, publishing settings, and variables.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "readDocument",
    description: "Read up to 20 complete native Plate nodes by stable ID or top-level range from the current open document.",
    inputSchema: { type: "object", properties: { ids: { type: "array", items: { type: "string", maxLength: 500 }, maxItems: 20 }, offset: { type: "integer", minimum: 0 }, limit: { type: "integer", minimum: 1, maximum: 20 } }, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "applyDocumentChanges",
    description: "Apply one atomic batch of native document operations, then wait for the normal save barrier. Pass the latest document identity and revision. Applied edits remain visible if saving fails or work is stopped.",
    inputSchema: { type: "object", properties: { documentId: { type: "string", minLength: 1 }, expectedRevision: { type: "string", minLength: 1 }, operationId: { type: "string", minLength: 1, maxLength: 128 }, operations: { type: "array", minItems: 1, maxItems: 40, items: { oneOf: operationItemSchemas } } }, required: ["documentId", "expectedRevision", "operationId", "operations"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "compileDocument",
    description: "Compile the captured current document with the Typst PDF pipeline and return diagnostics. The result is rejected as stale if the live document changes while compiling.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "showChanges",
    description: "Compare the current native document with the snapshot from when these live tools were enabled and return bounded node and metadata changes.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "undoDocumentChanges",
    description: "Undo the latest verified live-tool batch only while the document still has that exact applied revision. This cannot overwrite later user edits.",
    inputSchema: { type: "object", properties: { expectedAppliedRevision: { type: "string", minLength: 1, maxLength: 1000 } }, required: ["expectedAppliedRevision"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
] as const
