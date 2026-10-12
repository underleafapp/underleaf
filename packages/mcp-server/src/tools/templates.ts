import { randomUUID } from "node:crypto"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA } from "@underleaf/contracts/agent/targets"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA } from "@underleaf/document-core/schema"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { z } from "zod"
import { actorForMcp, registerMcpTool } from "./common"

const TEMPLATE_DEFINITION_SCHEMA = z.object({
  title: z.string().trim().min(1).max(500),
  description: z.string().max(2000).optional(),
  state: DOCUMENT_SNAPSHOT_DATA_SCHEMA,
}).strict()
const TEMPLATE_READ = { readOnlyHint: true, openWorldHint: false } as const
const TEMPLATE_MUTATION = { readOnlyHint: false, openWorldHint: false } as const

export function registerTemplateTools(server: McpServer, runtime: UnderleafAgentRuntime): void {
  const context = { runtime, actor: actorForMcp(runtime) }

  registerMcpTool(server, context, "underleaf_templates_list", "Search a selected cloud profile's personal and marketplace templates.", z.object({
    profile: z.string().trim().min(1).max(64),
    query: z.string().trim().max(200).optional(),
    cursor: z.string().max(1024).optional(),
    limit: z.number().int().min(1).max(100).default(20),
  }).strict(), ({ profile, query, cursor, limit }, { runtime: service }, signal) => service.templates.list({ profile, ...(query ? { query } : {}), ...(cursor ? { cursor } : {}), limit }, signal), TEMPLATE_READ)

  registerMcpTool(server, context, "underleaf_template_read", "Read a native template definition and its current revision.", z.object({
    profile: z.string().trim().min(1).max(64),
    templateId: z.string().trim().min(1).max(256),
  }).strict(), ({ profile, templateId }, { runtime: service }, signal) => service.templates.read({ profile, templateId }, signal), TEMPLATE_READ)

  registerMcpTool(server, context, "underleaf_template_save", "Create or revision-check a native document template.", z.object({
    profile: z.string().trim().min(1).max(64),
    templateId: z.string().trim().min(1).max(256).optional(),
    expectedRevision: z.string().trim().min(1).max(1000).optional(),
    operationId: z.string().trim().min(1).max(128).optional(),
    definition: TEMPLATE_DEFINITION_SCHEMA,
  }).strict().superRefine((input, context) => {
    if ((input.templateId === undefined) !== (input.expectedRevision === undefined)) {
      context.addIssue({ code: "custom", path: ["expectedRevision"], message: "Updating a template requires both its ID and observed revision; creation uses neither." })
    }
  }), ({ profile, templateId, expectedRevision, operationId, definition }, { runtime: service, actor }, signal) => service.templates.save({
    profile,
    ...(templateId ? { templateId, expectedRevision } : {}),
    operationId: operationId ?? randomUUID(),
    definition,
  }, actor, signal), TEMPLATE_MUTATION)

  registerMcpTool(server, context, "underleaf_template_apply", "Apply a cloud template's full native state to an explicitly targeted document with revision checking.", z.object({
    profile: z.string().trim().min(1).max(64),
    templateId: z.string().trim().min(1).max(256),
    target: DOCUMENT_TARGET_SCHEMA,
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ profile, templateId, target, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.templates.apply({
    profile, templateId, target, expectedRevision, operationId: operationId ?? randomUUID(),
  }, actor, signal), TEMPLATE_MUTATION)

  registerMcpTool(server, context, "underleaf_template_delete", "Permanently delete a template after its revision is verified.", z.object({
    profile: z.string().trim().min(1).max(64),
    templateId: z.string().trim().min(1).max(256),
    expectedRevision: z.string().trim().min(1).max(1000),
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ profile, templateId, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.templates.delete({
    profile, templateId, expectedRevision, operationId: operationId ?? randomUUID(),
  }, actor, signal), { ...TEMPLATE_MUTATION, destructiveHint: true })

  registerMcpTool(server, context, "underleaf_template_publish", "Publish a personal cloud template to the marketplace after revision checking.", z.object({
    profile: z.string().trim().min(1).max(64),
    templateId: z.string().trim().min(1).max(256),
    expectedRevision: z.string().trim().min(1).max(1000),
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ profile, templateId, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.templates.publish({
    profile, templateId, expectedRevision, operationId: operationId ?? randomUUID(),
  }, actor, signal), TEMPLATE_MUTATION)

  registerMcpTool(server, context, "underleaf_template_upvote", "Upvote or remove an upvote on a marketplace template.", z.object({
    profile: z.string().trim().min(1).max(64),
    templateId: z.string().trim().min(1).max(256),
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ profile, templateId, operationId }, { runtime: service, actor }, signal) => service.templates.upvote({
    profile, templateId, operationId: operationId ?? randomUUID(),
  }, actor, signal), TEMPLATE_MUTATION)
}
