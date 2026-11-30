import { randomUUID } from "node:crypto"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { AGENT_API_VERSION, OPERATION_ENVELOPE_SCHEMA } from "@underleaf/contracts/agent/operations"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA, validateTargetRevisionPair, type DocumentTarget } from "@underleaf/contracts/agent/targets"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import { applyPublishingPreset } from "@underleaf/application-core/presets"
import { savedStyleResolver } from "@underleaf/runtime-node/styles/catalog"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { COVER_FIELDS_IN_YAML, frontMatterYaml, parseFrontMatter } from "@underleaf/document-core/front-matter"
import type { LiveFileSession, UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { FORMAT_SPEC_SCHEMA } from "@underleaf/contracts/format-spec"
import { z } from "zod"
import { action, registerActionTool } from "./action-tool"
import { actorForMcp } from "./common"
import { editReport } from "./edit-report"
import { OPERATION_ID } from "./shared"

const COLLECTION_TARGET_SCHEMA = z.object({ kind: z.literal("local"), rootPath: z.string().trim().min(1).max(4096) }).strict()
const PAGE = {
  offset: z.number().int().nonnegative().max(1_000_000).default(0),
  // Larger limits are clamped rather than rejected: asking for "everything" should not cost a retry.
  limit: z.number().int().min(1).max(100_000).transform((limit) => Math.min(limit, 100)).optional(),
  maxBytes: z.number().int().min(1024).max(512_000).default(250_000),
}
const TARGET = { target: DOCUMENT_TARGET_SCHEMA }

/** Local files open in the local editor, one session per path, for the life of this server. */
const fileSessions = new Map<string, LiveFileSession>()

/** The running editor session for a local file, if one was opened. */
export function fileSessionFor(path: string): LiveFileSession | undefined {
  return fileSessions.get(path)
}

/** Open a local file in the editor, or return its running session: one per path, shared by `open` and writes. */
export async function openFileSession(service: UnderleafAgentRuntime, target: DocumentTarget, path: string): Promise<LiveFileSession> {
  const existing = fileSessions.get(path)
  if (existing) return existing
  const pending = opening.get(path) ?? service.live.openFile({ target }).then((session) => {
    fileSessions.set(path, session)
    void session.closed.then(() => { if (fileSessions.get(path) === session) fileSessions.delete(path) })
    return session
  }).finally(() => opening.delete(path))
  opening.set(path, pending)
  return pending
}
const opening = new Map<string, Promise<LiveFileSession>>()

export async function closeFileSessions(): Promise<void> {
  const sessions = [...fileSessions.values()]
  fileSessions.clear()
  await Promise.allSettled(sessions.map((session) => session.close()))
}
const LIFECYCLE = { ...TARGET, expectedRevision: REVISION_EXPECTATION_SCHEMA, operationId: OPERATION_ID }
/** Compact reads are small, so return a whole paper by default instead of 20 blocks. */
const COMPACT_DEFAULT_LIMIT = 100
const GENERATED_ID = /^md-[0-9a-f]{8}-\d+$/

type Json = Record<string, unknown>
const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)

/** The exact expectedRevision to pass to the next mutation, so agents never pick the wrong field. */
function expectationOf(value: Json): Json | undefined {
  // 16 hex characters: short enough that agents copy it without slips, resolved exactly on the way back in.
  return typeof value.fileDigest === "string" ? { fileDigest: value.fileDigest.slice(0, 16) } : undefined
}

/**
 * Agent-facing result shaping: add `expectedRevision` for the next write and shorten long lists of
 * generated block IDs (a fresh paper inserts hundreds) to the IDs the agent named plus a count.
 */
/** Fields every write result carries that an agent never acts on; `expectedRevision` replaces the revision fields. */
const QUIET_WRITE_FIELDS = ["apiVersion", "operationId", "target", "persisted", "writeKnown", "revision", "fileDigest", "documentId"]

export function shapeWriteResult(value: unknown): unknown {
  if (!isRecord(value)) return value
  const shaped: Json = { ...value }
  if (value.ok === true && "applied" in value) {
    for (const key of QUIET_WRITE_FIELDS) delete shaped[key]
    if (value.applied === true) delete shaped.applied
  }
  const expectedRevision = expectationOf(value)
  if (expectedRevision && value.ok !== false) shaped.expectedRevision = expectedRevision
  if (isRecord(value.changes)) {
    const changes: Json = { ...value.changes }
    for (const key of ["inserted", "updated", "removed", "metadata"]) {
      const ids = changes[key]
      if (!Array.isArray(ids)) continue
      if (ids.length === 0) { delete changes[key]; continue }
      if (ids.length <= 12) continue
      const named = ids.filter((id) => typeof id === "string" && !GENERATED_ID.test(id))
      changes[key] = named
      changes[`${key}Count`] = ids.length
    }
    shaped.changes = changes
  }
  return shaped
}

/**
 * A compact read is what the agent edits from: the Markdown (with the title block as the YAML front
 * matter a write accepts) plus only what the next write needs. Document IDs, both revision forms and
 * the raw publishing object are left out; `expectedRevision` is the one to pass back.
 */
export function shapeCompactRead(value: unknown): unknown {
  if (!isRecord(value) || typeof value.markdown !== "string") return value
  const publishing = isRecord(value.publishing) ? value.publishing : {}
  const { frontMatter, headingNumbering, coverPage, maxPages, ...otherPublishing } = publishing
  const yaml = value.offset === 0 ? frontMatterYaml(parseFrontMatter(frontMatter), typeof headingNumbering === "string" && headingNumbering !== "" ? true : undefined, coverPage, maxPages) : ""
  // The cover's text fields are in the YAML; only what YAML cannot hold (a logo, a font) stays in the header.
  if (isRecord(coverPage)) {
    const rest = Object.fromEntries(Object.entries(coverPage).filter(([key]) => !COVER_FIELDS_IN_YAML.has(key)))
    if (!yaml || coverPage.enabled === false) otherPublishing.coverPage = coverPage
    else if (Object.keys(rest).length) otherPublishing.coverPage = rest
  }
  const variables = Array.isArray(value.variables) && value.variables.length ? { variables: value.variables } : {}
  return {
    format: "compact",
    expectedRevision: expectationOf(value),
    offset: value.offset, returned: value.returned, total: value.total,
    ...(value.truncated ? { truncated: true, nextOffset: value.nextOffset } : {}),
    ...(Object.keys(otherPublishing).length ? { publishing: otherPublishing } : {}),
    ...variables,
    markdown: yaml ? `${yaml}\n\n${value.markdown}` : value.markdown,
  }
}

/**
 * Run a write and add `edited`: every block it changed, before and after, as compact Markdown, and
 * every setting it changed. The agent verifies its edit from this instead of reading the document.
 */
async function withEditReport(service: UnderleafAgentRuntime, target: DocumentTarget, signal: AbortSignal | undefined, write: () => Promise<unknown>): Promise<unknown> {
  // The report is extra: a runtime that cannot capture documents still writes, just without it.
  const capture = () => Promise.resolve().then(() => service.documents.capture(target, signal)).catch(() => undefined)
  const before = await capture()
  const result = await write()
  if (!before || !isRecord(result) || result.ok !== true || result.applied === false) return shapeWriteResult(result)
  const after = await capture()
  const edited = after ? await editReport(before.document, after.document).catch(() => undefined) : undefined
  return { ...(shapeWriteResult(result) as Json), ...(edited ? { edited } : {}) }
}

export function registerDocumentTools(server: McpServer, runtime: UnderleafAgentRuntime): void {
  const context = { runtime, actor: actorForMcp(runtime) }

  registerActionTool(server, context, "underleaf_document",
    "Create, rename, duplicate, star, trash, restore and delete whole local documents. Mutations need expectedRevision from underleaf_read document_read; guide: underleaf://guide/operations.", {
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
          fileName: z.string().trim().min(1).max(200).optional(),
          markdown: z.string().max(2_000_000).optional(),
          // A new file has no revision yet; agents that send an empty one by habit are not refused for it.
          expectedRevision: z.object({}).strict().optional(),
        }).strict(),
        destructive: false,
        note: "local fileName (e.g. paper) names the file; markdown fills the new document in the same call and returns diagnostics, the PDF path and expectedRevision",
        run: async ({ scope, title, operationId, document, fileName, markdown }, { runtime: service, actor }, signal) => {
          const id = operationId ?? randomUUID()
          const created = await service.documents.create({ scope, operationId: id, ...(fileName === undefined ? {} : { fileName }), ...(document ? { document } : { title }) }, actor, signal)
          const read = await service.documents.read({ target: created.target, offset: 0, limit: 2, maxBytes: 250_000, format: "json" }, signal) as Json
          if (markdown === undefined || markdown.trim() === "") return shapeWriteResult({ ...created, ...(typeof read.fileDigest === "string" ? { fileDigest: read.fileDigest } : {}) })
          // A blank document holds one empty paragraph: replace it, so the paper starts at the top.
          const content = Array.isArray(read.content) ? read.content as Json[] : []
          const blank = content.length === 1 && isRecord(content[0]) && JSON.stringify(content[0].children) === JSON.stringify([{ text: "" }]) ? content[0].id : undefined
          const result = await service.operations.apply({
            apiVersion: AGENT_API_VERSION,
            target: created.target,
            expectedRevision: typeof read.fileDigest === "string" ? { fileDigest: read.fileDigest } : { revision: created.revision },
            operationId: `${id}:content`,
            operations: [typeof blank === "string"
              ? { name: "replaceWithMarkdown", args: { nodeIds: [blank], markdown } }
              : { name: "insertMarkdown", args: { markdown } }],
          }, actor, signal)
          return shapeWriteResult(result)
        },
      }),
      read: action({
        schema: z.object({ ...TARGET, expectedRevision: z.string().max(1000).optional(), ...PAGE, format: z.enum(["json", "compact"]).default("json") }).strict(),
        readOnly: true,
        note: "paged blocks as Plate JSON or format=compact Underleaf Markdown with {#id} per block (compact returns up to 100 blocks by default)",
        run: async ({ target, expectedRevision, offset, limit, maxBytes, format }, { runtime: service }, signal) => {
          const read = await service.documents.read({
            target,
            ...(expectedRevision === undefined ? {} : { expectedRevision }),
            offset, limit: limit ?? (format === "compact" ? COMPACT_DEFAULT_LIMIT : 20), maxBytes, format,
          }, signal)
          return format === "compact" ? shapeCompactRead(read) : shapeWriteResult(read)
        },
      }),
      check: action({
        schema: z.object(TARGET).strict(),
        readOnly: true,
        note: "compile-free diagnostics: schema, refs, citations, equations, academic profile",
        run: ({ target }, { runtime: service }, signal) => service.documents.check(target, signal),
      }),
      check_against: action({
        schema: z.object({ ...TARGET, spec: z.union([z.string().trim().min(1).max(64), FORMAT_SPEC_SCHEMA]), measure: z.boolean().default(true) }).strict(),
        readOnly: true,
        note: "check against a format spec (id from format_specs, or a spec object); renders to measure pages and overflow unless measure=false; skipped rules are never passes; fix every error diagnostic and re-run",
        run: ({ target, spec, measure }, { runtime: service }, signal) => service.documents.checkAgainst({ target, spec, measure }, signal),
      }),
      link: action({
        schema: z.object(TARGET).strict(),
        readOnly: true,
        run: ({ target }, { runtime: service }, signal) => service.documents.link(target, signal),
      }),
      open: action({
        schema: z.object(TARGET).strict(),
        note: "opens the file in the local editor; the URL stays live until close_session or server exit",
        run: async ({ target }, { runtime: service }, signal) => {
          const { path } = await service.documents.link(target, signal)
          const session = await openFileSession(service, target, path)
          return { target, sessionId: session.sessionId, url: session.url, path, note: "Give the person url: they edit there, and your writes to this file appear in it within a second. Do not run `underleaf open` yourself." }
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

  // apiVersion has one value and operationId only dedupes retries: default both rather than refuse a write for leaving them out.
  // expectedRevision is always required: every write result carries the next one, so editing what you
  // just wrote needs no read. If someone else edited since, the service applies the batch only when it
  // provably touches none of their changes (see application-core rebase.ts); otherwise STALE_REVISION.
  const operationShape = z.object({
    ...OPERATION_ENVELOPE_SCHEMA.shape,
    apiVersion: z.literal(AGENT_API_VERSION).default(AGENT_API_VERSION),
    operationId: OPERATION_ID,
  }).strict().superRefine((envelope, ctx) => {
    const issue = validateTargetRevisionPair(envelope.target, envelope.expectedRevision, { localRevision: true })
    if (issue) ctx.addIssue({ code: "custom", path: ["expectedRevision"], message: issue })
  })
  const WRITE = { ...LIFECYCLE, reason: z.string().trim().max(200).optional() }
  type Revision = z.infer<typeof REVISION_EXPECTATION_SCHEMA>
  const apply = (service: UnderleafAgentRuntime, actor: Parameters<UnderleafAgentRuntime["operations"]["apply"]>[1], input: { target: DocumentTarget; expectedRevision: Revision; operationId?: string; reason?: string }, operations: Array<{ name: string; args: Record<string, unknown> }>, signal?: AbortSignal) =>
    withEditReport(service, input.target, signal, () => service.operations.apply({
      apiVersion: AGENT_API_VERSION, target: input.target, expectedRevision: input.expectedRevision,
      operationId: input.operationId ?? randomUUID(), operations, ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
    }, actor, signal))
  registerActionTool(server, context, "underleaf_apply",
    "Change a document in one all-or-nothing batch; the result has diagnostics, pdf, pages, the changed blocks before and after, and the expectedRevision for your next write. Operations: underleaf://guide/operations.", {
      operations: action({
        schema: operationShape,
        destructive: true,
        note: "[{name,args}]: replaceText{find,replace,all?} matches any text the compact read shows (front matter, table rows, fence JSON); insertMarkdown{markdown,afterId?}; replaceWithMarkdown{nodeIds,markdown}; setElementProperties{nodeId,properties}; updatePublishing{...}",
        run: async ({ operations, ...envelope }, { runtime: service, actor }, signal) => apply(service, actor, envelope, operations, signal),
      }),
      set_publishing: action({
        schema: z.object({ ...WRITE, publishing: z.record(z.string(), z.unknown()) }).strict(),
        note: "change only the fields you pass; frontMatter merges field by field, null removes a field",
        run: ({ publishing, ...input }, { runtime: service, actor }, signal) => apply(service, actor, input, [{ name: "updatePublishing", args: publishing }], signal),
      }),
      set_variables: action({
        schema: z.object({ ...WRITE, variables: z.array(z.object({ key: z.string(), value: z.string() }).strict()).max(200) }).strict(),
        destructive: true,
        note: "replace all variables",
        run: ({ variables, ...input }, { runtime: service, actor }, signal) => apply(service, actor, input, [{ name: "setVariables", args: { variables } }], signal),
      }),
      apply_preset: action({
        schema: z.object({ ...WRITE, presetId: z.string().trim().min(1).max(80) }).strict(),
        destructive: true,
        note: "margins (compact|normal|wide), a style id from underleaf_read presets, or a saved user:<id>",
        run: ({ target, presetId, expectedRevision, operationId }, { runtime: service, actor }, signal) => withEditReport(service, target, signal, () => applyPublishingPreset(service.operations, {
          target, presetId, expectedRevision, operationId: operationId ?? randomUUID(),
        }, actor, signal, savedStyleResolver())),
      }),
      receipt: action({
        schema: z.object({ ...TARGET, operationId: z.string().trim().min(1).max(128) }).strict(),
        readOnly: true,
        note: "look up a mutation result before retrying an uncertain operationId",
        run: ({ target, operationId }, { runtime: service }, signal) => service.operations.receipt({ target, operationId }, signal),
      }),
    }, { readPrefix: "" })
}
