import { randomUUID } from "node:crypto"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { AGENT_API_VERSION, OPERATION_ENVELOPE_SCHEMA } from "@underleaf/contracts/agent/operations"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA } from "@underleaf/contracts/agent/targets"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { z } from "zod"
import { actorForMcp, registerMcpTool, type McpToolContext } from "./common"

const COLLECTION_TARGET_SCHEMA = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("cloud"), profile: z.string().trim().min(1).max(64) }).strict(),
  z.object({ kind: z.literal("local"), rootPath: z.string().trim().min(1).max(4096) }).strict(),
])
const PAGE_SCHEMA = z.object({
  offset: z.number().int().nonnegative().max(1_000_000).default(0),
  limit: z.number().int().min(1).max(100).default(20),
  maxBytes: z.number().int().min(1024).max(512_000).default(250_000),
}).strict()
const MUTATION_ANNOTATIONS = { readOnlyHint: false, openWorldHint: false } as const

export function registerDocumentTools(server: McpServer, runtime: UnderleafAgentRuntime): void {
  const context = { runtime, actor: actorForMcp(runtime) }

  registerMcpTool(server, context, "underleaf_documents_list", "Search and paginate documents in one explicitly selected cloud profile or local project root.", z.object({
    scope: COLLECTION_TARGET_SCHEMA,
    query: z.string().trim().max(200).optional(),
    cursor: z.string().max(1024).optional(),
    limit: z.number().int().min(1).max(100).default(20),
    includeTrashed: z.boolean().default(false),
  }).strict(), ({ scope, query, cursor, limit, includeTrashed }, { runtime: service, actor }, signal) => service.documents.list({
    scope,
    ...(query === undefined ? {} : { query }),
    ...(cursor === undefined ? {} : { cursor }),
    limit,
    includeTrashed,
  }, actor, signal), { readOnlyHint: true, openWorldHint: false })

  registerMcpTool(server, context, "underleaf_documents_create", "Create a new native V2 document in the explicitly selected collection.", z.object({
    scope: COLLECTION_TARGET_SCHEMA,
    title: z.string().max(DOCUMENT_POLICY.maxTitleCharacters).default("Untitled document"),
    operationId: z.string().trim().min(1).max(128).optional(),
    document: UNDERLEAF_DOCUMENT_SCHEMA.optional(),
  }).strict(), ({ scope, title, operationId, document }, { runtime: service, actor }, signal) => {
    return service.documents.create({ scope, operationId: operationId ?? randomUUID(), ...(document ? { document } : { title }) }, actor, signal)
  }, { ...MUTATION_ANNOTATIONS, destructiveHint: false })

  registerMcpTool(server, context, "underleaf_document_read", "Read a bounded page of native V2 content and settings from an explicit target.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    expectedRevision: z.string().max(1000).optional(),
    ...PAGE_SCHEMA.shape,
  }).strict(), ({ target, expectedRevision, offset, limit, maxBytes }, { runtime: service }, signal) => service.documents.read({
    target,
    ...(expectedRevision === undefined ? {} : { expectedRevision }),
    offset,
    limit,
    maxBytes,
  }, signal), { readOnlyHint: true, openWorldHint: false })

  registerMcpTool(server, context, "underleaf_document_link", "Return the canonical website URL or local path for an explicit document target.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
  }).strict(), ({ target }, { runtime: service }, signal) => service.documents.link(target, signal), { readOnlyHint: true, openWorldHint: false })

  registerMcpTool(server, context, "underleaf_document_apply", "Apply a validated atomic native operation batch with an explicit target and revision expectation.", OPERATION_ENVELOPE_SCHEMA, (envelope, { runtime: service, actor }, signal) => service.operations.apply(envelope, actor, signal), MUTATION_ANNOTATIONS)

  registerLifecycleMutation(server, context, "underleaf_document_rename", "Rename a document with compare-and-swap revision checks.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    title: z.string().max(DOCUMENT_POLICY.maxTitleCharacters),
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ target, title, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.documents.rename({ target, title, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal))

  registerLifecycleMutation(server, context, "underleaf_document_duplicate", "Duplicate a document while creating fresh document, node, and owned asset identities.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ target, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.documents.duplicate({ target, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal))

  registerLifecycleMutation(server, context, "underleaf_document_star", "Star or unstar a document with revision checks.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    starred: z.boolean(),
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ target, starred, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.documents.setStarred({ target, starred, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal))

  registerLifecycleMutation(server, context, "underleaf_document_trash", "Move a document to trash with revision checks.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ target, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.documents.trash({ target, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal), true)

  registerLifecycleMutation(server, context, "underleaf_document_restore", "Restore a trashed document with revision checks.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ target, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.documents.restore({ target, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal))

  registerLifecycleMutation(server, context, "underleaf_document_delete", "Permanently delete a document after explicit confirmation.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
    confirmPermanent: z.literal(true),
  }).strict(), ({ target, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.documents.delete({ target, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal), true)

  registerMcpTool(server, context, "underleaf_operation_receipt", "Look up a mutation receipt before retrying an operation with an uncertain acknowledgement.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    operationId: z.string().trim().min(1).max(128),
  }).strict(), ({ target, operationId }, { runtime: service }, signal) => service.operations.receipt({ target, operationId }, signal), { readOnlyHint: true, openWorldHint: false })

  registerMcpTool(server, context, "underleaf_publishing_get", "Read the current native publishing settings and document revision.", z.object({ target: DOCUMENT_TARGET_SCHEMA }).strict(), async ({ target }, { runtime: service }, signal) => {
    const document = await service.documents.capture(target, signal)
    return { target, revision: document.revision, publishing: document.document.publishing }
  }, { readOnlyHint: true, openWorldHint: false })

  registerMcpTool(server, context, "underleaf_variables_get", "Read the current native document variables and revision.", z.object({ target: DOCUMENT_TARGET_SCHEMA }).strict(), async ({ target }, { runtime: service }, signal) => {
    const document = await service.documents.capture(target, signal)
    return { target, revision: document.revision, variables: document.document.variables }
  }, { readOnlyHint: true, openWorldHint: false })

  registerMcpTool(server, context, "underleaf_publishing_set", "Replace native publishing settings using an atomic revision-checked operation.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
    publishing: z.record(z.string(), z.unknown()),
  }).strict(), ({ target, expectedRevision, operationId, publishing }, { runtime: service, actor }, signal) => service.operations.apply({
    apiVersion: AGENT_API_VERSION,
    target,
    expectedRevision,
    operationId: operationId ?? randomUUID(),
    operations: [{ name: "setPublishing", args: { publishing } }],
  }, actor, signal), MUTATION_ANNOTATIONS)

  registerMcpTool(server, context, "underleaf_variables_set", "Replace native document variables using an atomic revision-checked operation.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
    variables: z.array(z.object({ key: z.string(), value: z.string() }).strict()).max(200),
  }).strict(), ({ target, expectedRevision, operationId, variables }, { runtime: service, actor }, signal) => service.operations.apply({
    apiVersion: AGENT_API_VERSION,
    target,
    expectedRevision,
    operationId: operationId ?? randomUUID(),
    operations: [{ name: "setVariables", args: { variables } }],
  }, actor, signal), MUTATION_ANNOTATIONS)
}

function registerLifecycleMutation<Schema extends z.ZodType>(
  server: McpServer,
  context: McpToolContext,
  name: string,
  description: string,
  schema: Schema,
  handler: (input: z.output<Schema>, context: McpToolContext, signal?: AbortSignal) => unknown | Promise<unknown>,
  destructive = false,
): void {
  registerMcpTool(server, context, name, description, schema, handler, {
    ...MUTATION_ANNOTATIONS,
    ...(destructive ? { destructiveHint: true } : {}),
  })
}
