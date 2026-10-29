import { randomUUID } from "node:crypto"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA } from "@underleaf/contracts/agent/targets"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA } from "@underleaf/document-core/schema"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { z } from "zod"
import { action, registerActionTool } from "./action-tool"
import { actorForMcp } from "./common"
import { OPERATION_ID, PROFILE } from "./shared"

const TEMPLATE_DEFINITION_SCHEMA = z.object({
  title: z.string().trim().min(1).max(500),
  description: z.string().max(2000).optional(),
  state: DOCUMENT_SNAPSHOT_DATA_SCHEMA,
}).strict()
const TEMPLATE_ID = z.string().trim().min(1).max(256)
const TEMPLATE_REVISION = z.string().trim().min(1).max(1000)
const TEMPLATE = { profile: PROFILE, templateId: TEMPLATE_ID }
const CHECKED = { ...TEMPLATE, expectedRevision: TEMPLATE_REVISION, operationId: OPERATION_ID }

export function registerTemplateTools(server: McpServer, runtime: UnderleafAgentRuntime): void {
  const context = { runtime, actor: actorForMcp(runtime) }

  registerActionTool(server, context, "underleaf_template",
    "Save, apply, publish, delete and upvote cloud templates (list/read: underleaf_read template_*).", {
      list: action({
        schema: z.object({
          profile: PROFILE,
          query: z.string().trim().max(200).optional(),
          cursor: z.string().max(1024).optional(),
          limit: z.number().int().min(1).max(100).default(20),
        }).strict(),
        readOnly: true,
        run: ({ profile, query, cursor, limit }, { runtime: service }, signal) =>
          service.templates.list({ profile, ...(query ? { query } : {}), ...(cursor ? { cursor } : {}), limit }, signal),
      }),
      read: action({
        schema: z.object(TEMPLATE).strict(),
        readOnly: true,
        run: ({ profile, templateId }, { runtime: service }, signal) => service.templates.read({ profile, templateId }, signal),
      }),
      save: action({
        schema: z.object({
          profile: PROFILE,
          templateId: TEMPLATE_ID.optional(),
          expectedRevision: TEMPLATE_REVISION.optional(),
          operationId: OPERATION_ID,
          definition: TEMPLATE_DEFINITION_SCHEMA,
        }).strict().superRefine((input, issues) => {
          if ((input.templateId === undefined) !== (input.expectedRevision === undefined)) {
            issues.addIssue({ code: "custom", path: ["expectedRevision"], message: "Updating a template requires both its ID and observed revision; creation uses neither." })
          }
        }),
        note: "create without templateId; update needs templateId+expectedRevision",
        run: ({ profile, templateId, expectedRevision, operationId, definition }, { runtime: service, actor }, signal) => service.templates.save({
          profile,
          ...(templateId ? { templateId, expectedRevision } : {}),
          operationId: operationId ?? randomUUID(),
          definition,
        }, actor, signal),
      }),
      apply: action({
        schema: z.object({
          ...TEMPLATE,
          target: DOCUMENT_TARGET_SCHEMA,
          expectedRevision: REVISION_EXPECTATION_SCHEMA,
          operationId: OPERATION_ID,
        }).strict(),
        destructive: true,
        note: "replaces the target document's state",
        run: ({ profile, templateId, target, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.templates.apply({
          profile, templateId, target, expectedRevision, operationId: operationId ?? randomUUID(),
        }, actor, signal),
      }),
      publish: action({
        schema: z.object(CHECKED).strict(),
        run: ({ profile, templateId, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.templates.publish({
          profile, templateId, expectedRevision, operationId: operationId ?? randomUUID(),
        }, actor, signal),
      }),
      delete: action({
        schema: z.object(CHECKED).strict(),
        destructive: true,
        note: "permanent",
        run: ({ profile, templateId, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.templates.delete({
          profile, templateId, expectedRevision, operationId: operationId ?? randomUUID(),
        }, actor, signal),
      }),
      upvote: action({
        schema: z.object({ ...TEMPLATE, operationId: OPERATION_ID }).strict(),
        note: "toggles",
        run: ({ profile, templateId, operationId }, { runtime: service, actor }, signal) => service.templates.upvote({
          profile, templateId, operationId: operationId ?? randomUUID(),
        }, actor, signal),
      }),
    })
}
