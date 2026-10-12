import { randomUUID } from "node:crypto"
import path from "node:path"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA, type DocumentTarget } from "@underleaf/contracts/agent/targets"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import { readBoundedFile } from "@underleaf/runtime-node/files/io"
import { resolveProjectPath } from "@underleaf/runtime-node/files/paths"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import type { ImportDestination, ImportPreviewRequest } from "@underleaf/application-core/import"
import { z } from "zod"
import { actorForMcp, registerMcpTool } from "./common"

const MUTATION = { readOnlyHint: false, openWorldHint: false } as const
const TARGET_READ = { readOnlyHint: true, openWorldHint: false } as const
const PAGE = {
  offset: z.number().int().nonnegative().max(1_000_000).default(0),
  limit: z.number().int().min(1).max(100).default(20),
}
const BOUNDED_PAGE = {
  ...PAGE,
  maxBytes: z.number().int().min(1024).max(512_000).default(250_000),
}
const IMPORT_DESTINATION_SCHEMA = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("cloud"), profile: z.string().trim().min(1).max(64) }).strict(),
  z.object({ kind: z.literal("local"), path: z.string().trim().min(1).max(4096) }).strict(),
])
const IMPORT_PREVIEW_SCHEMA = z.object({
  sourcePath: z.string().trim().min(1).max(4096),
  mimeType: z.string().trim().min(1).max(256).optional(),
  target: DOCUMENT_TARGET_SCHEMA.optional(),
  destination: IMPORT_DESTINATION_SCHEMA.optional(),
  pageLimit: z.number().int().min(1).max(100).default(20),
}).strict().superRefine((input, context) => {
  if (input.target !== undefined && input.destination !== undefined) {
    context.addIssue({ code: "custom", path: ["destination"], message: "Choose an existing target or a new destination, not both." })
  }
})
const IMPORT_COMMIT_SCHEMA = z.object({
  reviewId: z.string().trim().min(1).max(256),
  sourceDigest: z.string().regex(/^[a-f0-9]{64}$/i),
  operationId: z.string().trim().min(1).max(128).optional(),
  target: DOCUMENT_TARGET_SCHEMA.optional(),
  destination: IMPORT_DESTINATION_SCHEMA.optional(),
  expectedRevision: REVISION_EXPECTATION_SCHEMA.optional(),
  selectedItemIds: z.array(z.string().trim().min(1).max(256)).max(10_000).optional(),
}).strict().superRefine((input, context) => {
  if (input.target !== undefined && input.destination !== undefined) {
    context.addIssue({ code: "custom", path: ["destination"], message: "Choose an existing target or a new destination, not both." })
  }
  if (input.target === undefined && input.destination === undefined) {
    context.addIssue({ code: "custom", path: ["target"], message: "Choose the target or destination bound to the import review." })
  }
  if (input.target !== undefined && input.expectedRevision === undefined) {
    context.addIssue({ code: "custom", path: ["expectedRevision"], message: "Replacing an existing document requires its observed revision." })
  }
})
const SYNC_LOCAL_TARGET_SCHEMA = z.object({ kind: z.literal("local"), path: z.string().trim().min(1).max(4096) }).strict()
const SYNC_CLOUD_TARGET_SCHEMA = z.object({ kind: z.literal("cloud"), profile: z.string().trim().min(1).max(64), documentId: z.string().trim().min(1).max(500) }).strict()
const SNAPSHOT_SCHEMA = z.object({
  target: DOCUMENT_TARGET_SCHEMA,
  snapshotId: z.string().trim().min(1).max(256),
}).strict()

export function registerImportHistorySyncTools(server: McpServer, runtime: UnderleafAgentRuntime, projectRoot: string): void {
  const context = { runtime, actor: actorForMcp(runtime) }

  registerMcpTool(server, context, "underleaf_import_start", "Start a durable import conversion job from a bounded local source file.", IMPORT_PREVIEW_SCHEMA, async ({ sourcePath, mimeType, target, destination }, { runtime: service }, signal) => {
    const request = await importRequest(projectRoot, { sourcePath, mimeType, target, destination }, signal)
    return service.imports.start(request, { signal })
  }, MUTATION)

  registerMcpTool(server, context, "underleaf_import_preview", "Convert a bounded local source file into a paginated native V2 review without committing it.", IMPORT_PREVIEW_SCHEMA, async ({ sourcePath, mimeType, target, destination, pageLimit }, { runtime: service }, signal) => {
    const request = await importRequest(projectRoot, { sourcePath, mimeType, target, destination }, signal)
    const review = await service.imports.preview(request, { signal })
    return service.imports.readReview(review.reviewId, { offset: 0, limit: pageLimit }, { signal })
  }, { readOnlyHint: true, openWorldHint: false })

  registerMcpTool(server, context, "underleaf_import_read", "Read one bounded page from a persisted import review before deciding whether to commit it.", z.object({
    reviewId: z.string().trim().min(1).max(256),
    ...BOUNDED_PAGE,
  }).strict(), ({ reviewId, offset, limit }, { runtime: service }, signal) => service.imports.readReview(reviewId, { offset, limit }, { signal }), TARGET_READ)

  registerMcpTool(server, context, "underleaf_import_commit", "Commit a reviewed native import with the original source digest, explicit destination, and CAS expectation for replacements.", IMPORT_COMMIT_SCHEMA, ({ reviewId, sourceDigest, operationId, target, destination, expectedRevision, selectedItemIds }, { runtime: service }, signal) => service.imports.commit({
    reviewId,
    sourceDigest,
    operationId: operationId ?? randomUUID(),
    ...(target ? { target, expectedRevision } : {}),
    ...(destination ? { destination } : {}),
    ...(selectedItemIds ? { selectedItemIds } : {}),
  }, { signal }), MUTATION)

  registerMcpTool(server, context, "underleaf_history_list", "List recent document snapshots with pagination.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    cursor: z.string().max(1024).optional(),
    limit: z.number().int().min(1).max(100).default(20),
  }).strict(), ({ target, cursor, limit }, { runtime: service }, signal) => service.history.list({ target, ...(cursor ? { cursor } : {}), limit }, signal), TARGET_READ)

  registerMcpTool(server, context, "underleaf_history_read", "Read a bounded native V2 snapshot page and its document settings.", z.object({
    ...SNAPSHOT_SCHEMA.shape,
    offset: BOUNDED_PAGE.offset,
    limit: BOUNDED_PAGE.limit,
    maxBytes: BOUNDED_PAGE.maxBytes,
  }).strict(), ({ target, snapshotId, offset, limit, maxBytes }, { runtime: service }, signal) => service.history.read({ target, snapshotId, offset, limit, maxBytes }, signal), TARGET_READ)

  registerMcpTool(server, context, "underleaf_history_snapshot", "Save an explicit recovery snapshot for the current document revision.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
    reason: z.string().trim().max(500).optional(),
  }).strict(), ({ target, expectedRevision, operationId, reason }, { runtime: service, actor }, signal) => service.history.create({ target, expectedRevision, operationId: operationId ?? randomUUID(), ...(reason ? { reason } : {}) }, actor, signal), MUTATION)

  registerMcpTool(server, context, "underleaf_history_diff", "Compare two stored snapshots or compare one snapshot with the current document state.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    fromSnapshotId: z.string().trim().min(1).max(256),
    toSnapshotId: z.string().trim().min(1).max(256).optional(),
  }).strict(), ({ target, fromSnapshotId, toSnapshotId }, { runtime: service }, signal) => service.history.diff({ target, fromSnapshotId, ...(toSnapshotId ? { toSnapshotId } : {}) }, signal), TARGET_READ)

  registerMcpTool(server, context, "underleaf_history_restore", "Restore a stored native snapshot atomically after verifying the observed document revision.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    snapshotId: z.string().trim().min(1).max(256),
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ target, snapshotId, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.history.restore({ target, snapshotId, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal), { ...MUTATION, destructiveHint: true })

  registerMcpTool(server, context, "underleaf_sync_status", "Compare a selected local document with an optional cloud counterpart.", z.object({
    localTarget: SYNC_LOCAL_TARGET_SCHEMA,
    cloudTarget: SYNC_CLOUD_TARGET_SCHEMA.optional(),
  }).strict(), ({ localTarget, cloudTarget }, { runtime: service }, signal) => service.sync.status({ localTarget, ...(cloudTarget ? { cloudTarget } : {}) }, signal), TARGET_READ)

  registerMcpTool(server, context, "underleaf_sync_pull", "Pull a cloud document into a local project path using an atomic, conflict-aware write.", z.object({
    cloudTarget: SYNC_CLOUD_TARGET_SCHEMA,
    destinationPath: z.string().trim().min(1).max(4096),
    operationId: z.string().trim().min(1).max(128).optional(),
    overwrite: z.boolean().default(false),
  }).strict(), async ({ cloudTarget, destinationPath, operationId, overwrite }, { runtime: service }, signal) => {
    const destination = await resolveProjectPath(projectRoot, destinationPath, true)
    return service.sync.pull({ cloudTarget, destinationPath: destination, operationId: operationId ?? randomUUID(), overwrite }, signal)
  }, MUTATION)

  registerMcpTool(server, context, "underleaf_sync_push", "Push a selected local document to an existing cloud document or explicitly create one under a chosen profile.", z.object({
    localTarget: SYNC_LOCAL_TARGET_SCHEMA,
    cloudTarget: SYNC_CLOUD_TARGET_SCHEMA.optional(),
    createAt: z.object({ profile: z.string().trim().min(1).max(64) }).strict().optional(),
    expectedRevision: REVISION_EXPECTATION_SCHEMA.optional(),
    expectedLocalDigest: z.string().regex(/^[a-f0-9]{64}$/i).optional(),
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict().superRefine((input, issue) => {
    if ((input.cloudTarget === undefined) === (input.createAt === undefined)) issue.addIssue({ code: "custom", path: ["cloudTarget"], message: "Choose exactly one existing cloud target or create profile." })
    if (input.cloudTarget && input.expectedRevision === undefined) issue.addIssue({ code: "custom", path: ["expectedRevision"], message: "Pushing to an existing document requires its observed revision." })
    if (input.createAt && input.expectedRevision !== undefined) issue.addIssue({ code: "custom", path: ["expectedRevision"], message: "A newly created document has no prior revision." })
  }), ({ localTarget, cloudTarget, createAt, expectedRevision, expectedLocalDigest, operationId }, { runtime: service }, signal) => service.sync.push({
    localTarget,
    ...(cloudTarget ? { cloudTarget, expectedRevision } : { createAt }),
    ...(expectedLocalDigest ? { expectedLocalDigest } : {}),
    operationId: operationId ?? randomUUID(),
  }, signal), MUTATION)

  registerMcpTool(server, context, "underleaf_sync_resolve", "Resolve a local and cloud divergence by selecting which observed side to keep.", z.object({
    localTarget: SYNC_LOCAL_TARGET_SCHEMA,
    cloudTarget: SYNC_CLOUD_TARGET_SCHEMA,
    resolution: z.enum(["keep-local", "keep-cloud"]),
    expectedRevision: REVISION_EXPECTATION_SCHEMA.optional(),
    expectedLocalDigest: z.string().regex(/^[a-f0-9]{64}$/i),
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict().superRefine((input, issue) => {
    if (input.resolution === "keep-local" && (input.expectedRevision?.revision === undefined || input.expectedRevision.serverVersion === undefined || input.expectedRevision.fileDigest !== undefined)) {
      issue.addIssue({ code: "custom", path: ["expectedRevision"], message: "Keeping local requires the observed cloud revision and server version." })
    }
    if (input.resolution === "keep-cloud" && input.expectedRevision !== undefined) {
      issue.addIssue({ code: "custom", path: ["expectedRevision"], message: "Keeping cloud uses the cloud's current revision; omit expectedRevision." })
    }
  }), ({ localTarget, cloudTarget, resolution, expectedRevision, expectedLocalDigest, operationId }, { runtime: service }, signal) => service.sync.resolve({
    localTarget, cloudTarget, resolution, ...(expectedRevision ? { expectedRevision } : {}), expectedLocalDigest, operationId: operationId ?? randomUUID(),
  }, signal), { ...MUTATION, destructiveHint: true })
}

async function importRequest(
  projectRoot: string,
  input: { sourcePath: string; mimeType?: string; target?: DocumentTarget; destination?: ImportDestination },
  signal?: AbortSignal,
): Promise<ImportPreviewRequest> {
  const inputPath = await resolveProjectPath(projectRoot, input.sourcePath)
  const bytes = await readBoundedFile(inputPath, Math.min(DOCUMENT_POLICY.maxRequestBytes, 20 * 1024 * 1024), signal)
  return {
    source: { fileName: path.basename(inputPath), mimeType: input.mimeType ?? inferMimeType(inputPath), bytes },
    ...(input.target ? { target: input.target } : {}),
    ...(input.destination ? { destination: input.destination } : {}),
  }
}

function inferMimeType(filePath: string): string {
  const extension = path.extname(filePath).slice(1).toLowerCase()
  const types: Readonly<Record<string, string>> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml",
    md: "text/markdown", markdown: "text/markdown", pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    html: "text/html", htm: "text/html", typ: "text/plain", json: "application/json",
  }
  return types[extension] ?? "application/octet-stream"
}
