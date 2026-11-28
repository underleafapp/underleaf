import { randomUUID } from "node:crypto"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA } from "@underleaf/contracts/agent/targets"
import { DOCUMENT_SNAPSHOT_DATA_SCHEMA } from "@underleaf/document-core/schema"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { z } from "zod"
import { action, registerActionTool } from "./action-tool"
import { actorForMcp } from "./common"
import { OPERATION_ID } from "./shared"

const TEMPLATE_DEFINITION_SCHEMA = z.object({
  title: z.string().trim().min(1).max(500),
  description: z.string().max(2000).optional(),
  state: DOCUMENT_SNAPSHOT_DATA_SCHEMA,
}).strict()
const TEMPLATE_ID = z.string().trim().min(1).max(256)
const TEMPLATE_REVISION = z.string().trim().min(1).max(1000)
const TEMPLATE = { templateId: TEMPLATE_ID }
const CHECKED = { ...TEMPLATE, expectedRevision: TEMPLATE_REVISION, operationId: OPERATION_ID }

export function registerTemplateTools(server: McpServer, runtime: UnderleafAgentRuntime): void {
  const context = { runtime, actor: actorForMcp(runtime) }

  registerActionTool(server, context, "underleaf_template",
    "Save, apply and delete personal templates kept on this computer (list/read: underleaf_read template_*).", {
      list: action({
        schema: z.object({
          query: z.string().trim().max(200).optional(),
          cursor: z.string().max(1024).optional(),
          limit: z.number().int().min(1).max(100).default(20),
        }).strict(),
        readOnly: true,
        run: ({ query, cursor, limit }, { runtime: service }, signal) =>
          service.templates.list({ ...(query ? { query } : {}), ...(cursor ? { cursor } : {}), limit }, signal),
      }),
      read: action({
        schema: z.object(TEMPLATE).strict(),
        readOnly: true,
        run: ({ templateId }, { runtime: service }, signal) => service.templates.read({ templateId }, signal),
      }),
      save: action({
        schema: z.object({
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
        run: ({ templateId, expectedRevision, operationId, definition }, { runtime: service, actor }, signal) => service.templates.save({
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
        run: ({ templateId, target, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.templates.apply({
          templateId, target, expectedRevision, operationId: operationId ?? randomUUID(),
        }, actor, signal),
      }),
      delete: action({
        schema: z.object(CHECKED).strict(),
        destructive: true,
        note: "permanent",
        run: ({ templateId, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.templates.delete({
          templateId, expectedRevision, operationId: operationId ?? randomUUID(),
        }, actor, signal),
      }),
    })
}
