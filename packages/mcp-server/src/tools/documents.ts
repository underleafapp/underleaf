import { randomUUID } from "node:crypto"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { AGENT_API_VERSION, OPERATION_ENVELOPE_SCHEMA } from "@underleaf/contracts/agent/operations"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA } from "@underleaf/contracts/agent/targets"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import { applyPublishingPreset } from "@underleaf/application-core/presets"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import type { LiveFileSession, UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { z } from "zod"
import { action, registerActionTool } from "./action-tool"
import { actorForMcp } from "./common"
import { OPERATION_ID } from "./shared"

const COLLECTION_TARGET_SCHEMA = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("cloud"), profile: z.string().trim().min(1).max(64) }).strict(),
  z.object({ kind: z.literal("local"), rootPath: z.string().trim().min(1).max(4096) }).strict(),
])
const PAGE = {
  offset: z.number().int().nonnegative().max(1_000_000).default(0),
  limit: z.number().int().min(1).max(100).default(20),
  maxBytes: z.number().int().min(1024).max(512_000).default(250_000),
}
const TARGET = { target: DOCUMENT_TARGET_SCHEMA }

/** Local files open in the local editor, one session per path, for the life of this server. */
const fileSessions = new Map<string, LiveFileSession>()

export async function closeFileSessions(): Promise<void> {
  const sessions = [...fileSessions.values()]
  fileSessions.clear()
  await Promise.allSettled(sessions.map((session) => session.close()))
}
const LIFECYCLE = { ...TARGET, expectedRevision: REVISION_EXPECTATION_SCHEMA, operationId: OPERATION_ID }

export function registerDocumentTools(server: McpServer, runtime: UnderleafAgentRuntime): void {
  const context = { runtime, actor: actorForMcp(runtime) }

  registerActionTool(server, context, "underleaf_document",
    "Create, rename, duplicate, star, trash, restore and delete whole documents (cloud profile or local file). Mutations need expectedRevision from underleaf_read document_read; guide: underleaf://guide/operations.", {
      list: action({
        schema: z.object({
          scope: COLLECTION_TARGET_SCHEMA,
          query: z.string().trim().max(200).optional(),
          cursor: z.string().max(1024).optional(),
          limit: z.number().int().min(1).max(100).default(20),
          includeTrashed: z.boolean().default(false),
        }).strict(),
        readOnly: true,
        run: ({ scope, query, cursor, limit, includeTrashed }, { runtime: service, actor }, signal) => service.documents.list({
          scope,
          ...(query === undefined ? {} : { query }),
          ...(cursor === undefined ? {} : { cursor }),
          limit,
          includeTrashed,
        }, actor, signal),
      }),
      create: action({
        schema: z.object({
          scope: COLLECTION_TARGET_SCHEMA,
          title: z.string().max(DOCUMENT_POLICY.maxTitleCharacters).default("Untitled document"),
          operationId: OPERATION_ID,
          document: UNDERLEAF_DOCUMENT_SCHEMA.optional(),
        }).strict(),
        destructive: false,
        run: ({ scope, title, operationId, document }, { runtime: service, actor }, signal) =>
          service.documents.create({ scope, operationId: operationId ?? randomUUID(), ...(document ? { document } : { title }) }, actor, signal),
      }),
      read: action({
        schema: z.object({ ...TARGET, expectedRevision: z.string().max(1000).optional(), ...PAGE, format: z.enum(["json", "compact"]).default("json") }).strict(),
        readOnly: true,
        note: "paged blocks as Plate JSON or format=compact Underleaf Markdown with {#id} per block",
        run: ({ target, expectedRevision, offset, limit, maxBytes, format }, { runtime: service }, signal) => service.documents.read({
          target,
          ...(expectedRevision === undefined ? {} : { expectedRevision }),
          offset, limit, maxBytes, format,
        }, signal),
      }),
      check: action({
        schema: z.object(TARGET).strict(),
        readOnly: true,
        note: "compile-free diagnostics: schema, refs, citations, equations, academic profile",
        run: ({ target }, { runtime: service }, signal) => service.documents.check(target, signal),
      }),
      link: action({
        schema: z.object(TARGET).strict(),
        readOnly: true,
        run: ({ target }, { runtime: service }, signal) => service.documents.link(target, signal),
      }),
      open: action({
        schema: z.object(TARGET).strict(),
        note: "editor URL; a local file opens in the local editor (no account) and stays live until close_session or server exit",
        run: async ({ target }, { runtime: service }, signal) => {
          if (target.kind === "cloud") return service.documents.link(target, signal)
          const linked = await service.documents.link(target, signal)
          const path = linked.path ?? target.path
          const existing = fileSessions.get(path)
          if (existing) return { target, sessionId: existing.sessionId, url: existing.url, path, ...(existing.previewUrl ? { previewUrl: existing.previewUrl } : {}) }
          const session = await service.live.openFile({ target })
          fileSessions.set(path, session)
          void session.closed.then(() => { if (fileSessions.get(path) === session) fileSessions.delete(path) })
          return { target, sessionId: session.sessionId, url: session.url, path, ...(session.previewUrl ? { previewUrl: session.previewUrl } : {}) }
        },
      }),
      close_session: action({
        schema: z.object({ sessionId: z.string().uuid() }).strict(),
        note: "stop a local-file editor session; the file keeps its last saved content",
        run: async ({ sessionId }) => {
          const entry = [...fileSessions.entries()].find(([, session]) => session.sessionId === sessionId)
          if (!entry) return { sessionId, closed: false }
          fileSessions.delete(entry[0])
          await entry[1].close()
          return { sessionId, closed: true }
        },
      }),
      publishing: action({
        schema: z.object(TARGET).strict(),
        readOnly: true,
        note: "read publishing settings",
        run: async ({ target }, { runtime: service }, signal) => {
          const document = await service.documents.capture(target, signal)
          return { target, revision: document.revision, publishing: document.document.publishing }
        },
      }),
      variables: action({
        schema: z.object(TARGET).strict(),
        readOnly: true,
        note: "read document variables",
        run: async ({ target }, { runtime: service }, signal) => {
          const document = await service.documents.capture(target, signal)
          return { target, revision: document.revision, variables: document.document.variables }
        },
      }),
      rename: action({
        schema: z.object({ ...LIFECYCLE, title: z.string().max(DOCUMENT_POLICY.maxTitleCharacters) }).strict(),
        run: ({ target, title, expectedRevision, operationId }, { runtime: service, actor }, signal) =>
          service.documents.rename({ target, title, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal),
      }),
      duplicate: action({
        schema: z.object(LIFECYCLE).strict(),
        run: ({ target, expectedRevision, operationId }, { runtime: service, actor }, signal) =>
          service.documents.duplicate({ target, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal),
      }),
      star: action({
        schema: z.object({ ...LIFECYCLE, starred: z.boolean() }).strict(),
        run: ({ target, starred, expectedRevision, operationId }, { runtime: service, actor }, signal) =>
          service.documents.setStarred({ target, starred, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal),
      }),
      trash: action({
        schema: z.object(LIFECYCLE).strict(),
        destructive: true,
        run: ({ target, expectedRevision, operationId }, { runtime: service, actor }, signal) =>
          service.documents.trash({ target, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal),
      }),
      restore: action({
        schema: z.object(LIFECYCLE).strict(),
        run: ({ target, expectedRevision, operationId }, { runtime: service, actor }, signal) =>
          service.documents.restore({ target, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal),
      }),
      delete: action({
        schema: z.object({ ...LIFECYCLE, confirmPermanent: z.literal(true) }).strict(),
        destructive: true,
        note: "permanent",
        run: ({ target, expectedRevision, operationId }, { runtime: service, actor }, signal) =>
          service.documents.delete({ target, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal),
      }),
    })

  const operationShape = OPERATION_ENVELOPE_SCHEMA
  registerActionTool(server, context, "underleaf_apply",
    "Atomically change document content and settings with revision-checked native operations (catalog: underleaf://guide/operations, underleaf://guide/academic; charts/drawings: underleaf://guide/visuals). Retry check: underleaf_read receipt.", {
      operations: action({
        schema: operationShape,
        destructive: true,
        note: "batch of {name,args}; apiVersion=1",
        run: (envelope, { runtime: service, actor }, signal) => service.operations.apply(envelope, actor, signal),
      }),
      set_publishing: action({
        schema: z.object({ ...LIFECYCLE, publishing: z.record(z.string(), z.unknown()) }).strict(),
        destructive: true,
        note: "replace all publishing settings",
        run: ({ target, expectedRevision, operationId, publishing }, { runtime: service, actor }, signal) => service.operations.apply({
          apiVersion: AGENT_API_VERSION, target, expectedRevision, operationId: operationId ?? randomUUID(),
          operations: [{ name: "setPublishing", args: { publishing } }],
        }, actor, signal),
      }),
      set_variables: action({
        schema: z.object({ ...LIFECYCLE, variables: z.array(z.object({ key: z.string(), value: z.string() }).strict()).max(200) }).strict(),
        destructive: true,
        note: "replace all variables",
        run: ({ target, expectedRevision, operationId, variables }, { runtime: service, actor }, signal) => service.operations.apply({
          apiVersion: AGENT_API_VERSION, target, expectedRevision, operationId: operationId ?? randomUUID(),
          operations: [{ name: "setVariables", args: { variables } }],
        }, actor, signal),
      }),
      apply_preset: action({
        schema: z.object({ ...LIFECYCLE, presetId: z.enum(["compact", "normal", "wide"]) }).strict(),
        destructive: true,
        run: ({ target, presetId, expectedRevision, operationId }, { runtime: service, actor }, signal) => applyPublishingPreset(service.operations, {
          target, presetId, expectedRevision, operationId: operationId ?? randomUUID(),
        }, actor, signal),
      }),
      receipt: action({
        schema: z.object({ ...TARGET, operationId: z.string().trim().min(1).max(128) }).strict(),
        readOnly: true,
        note: "look up a mutation result before retrying an uncertain operationId",
        run: ({ target, operationId }, { runtime: service }, signal) => service.operations.receipt({ target, operationId }, signal),
      }),
    }, { readPrefix: "" })
}
