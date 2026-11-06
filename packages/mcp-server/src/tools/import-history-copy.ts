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
import { action, registerActionTool } from "./action-tool"
import { actorForMcp } from "./common"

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
const LOCAL_TARGET_SCHEMA = z.object({ kind: z.literal("local"), path: z.string().trim().min(1).max(4096) }).strict()
const CLOUD_TARGET_SCHEMA = z.object({ kind: z.literal("cloud"), profile: z.string().trim().min(1).max(64), documentId: z.string().trim().min(1).max(500) }).strict()
const SNAPSHOT_SCHEMA = z.object({
  target: DOCUMENT_TARGET_SCHEMA,
  snapshotId: z.string().trim().min(1).max(256),
}).strict()

export function registerImportHistoryCopyTools(server: McpServer, runtime: UnderleafAgentRuntime, projectRoot: string): void {
  const context = { runtime, actor: actorForMcp(runtime) }

  registerActionTool(server, context, "underleaf_import",
    "Convert a local source file (markdown, docx, html, pdf, typ, images) into a reviewable native document: start or commit here; preview/read reviews via underleaf_read import_*.", {
      start: action({
        schema: IMPORT_PREVIEW_SCHEMA,
        note: "durable conversion job; poll with underleaf_read job_status",
        run: async ({ sourcePath, mimeType, target, destination }, { runtime: service }, signal) => {
          const request = await importRequest(projectRoot, { sourcePath, mimeType, target, destination }, signal)
          return service.imports.start(request, { signal })
        },
      }),
      preview: action({
        schema: IMPORT_PREVIEW_SCHEMA,
        readOnly: true,
        note: "synchronous first page of the review",
        run: async ({ sourcePath, mimeType, target, destination, pageLimit }, { runtime: service }, signal) => {
          const request = await importRequest(projectRoot, { sourcePath, mimeType, target, destination }, signal)
          const review = await service.imports.preview(request, { signal })
          return service.imports.readReview(review.reviewId, { offset: 0, limit: pageLimit }, { signal })
        },
      }),
      read: action({
        schema: z.object({ reviewId: z.string().trim().min(1).max(256), ...BOUNDED_PAGE }).strict(),
        readOnly: true,
        run: ({ reviewId, offset, limit }, { runtime: service }, signal) => service.imports.readReview(reviewId, { offset, limit }, { signal }),
      }),
      commit: action({
        schema: IMPORT_COMMIT_SCHEMA,
        destructive: true,
        note: "replacing an existing target needs expectedRevision",
        run: ({ reviewId, sourceDigest, operationId, target, destination, expectedRevision, selectedItemIds }, { runtime: service }, signal) => service.imports.commit({
          reviewId,
          sourceDigest,
          operationId: operationId ?? randomUUID(),
          ...(target ? { target, expectedRevision } : {}),
          ...(destination ? { destination } : {}),
          ...(selectedItemIds ? { selectedItemIds } : {}),
        }, { signal }),
      }),
    })

  registerActionTool(server, context, "underleaf_history", "Every write is a saved version (snapshotId v<N>). Undo the latest change, restore any version, or name a checkpoint (list, read, diff: underleaf_read history_*).", {
    list: action({
      schema: z.object({
        target: DOCUMENT_TARGET_SCHEMA,
        cursor: z.string().max(1024).optional(),
        limit: z.number().int().min(1).max(100).default(20),
      }).strict(),
      readOnly: true,
      run: ({ target, cursor, limit }, { runtime: service }, signal) => service.history.list({ target, ...(cursor ? { cursor } : {}), limit }, signal),
    }),
    read: action({
      schema: z.object({ ...SNAPSHOT_SCHEMA.shape, offset: BOUNDED_PAGE.offset, limit: BOUNDED_PAGE.limit, maxBytes: BOUNDED_PAGE.maxBytes }).strict(),
      readOnly: true,
      run: ({ target, snapshotId, offset, limit, maxBytes }, { runtime: service }, signal) => service.history.read({ target, snapshotId, offset, limit, maxBytes }, signal),
    }),
    diff: action({
      schema: z.object({
        target: DOCUMENT_TARGET_SCHEMA,
        fromSnapshotId: z.string().trim().min(1).max(256),
        toSnapshotId: z.string().trim().min(1).max(256).optional(),
      }).strict(),
      readOnly: true,
      note: "omit toSnapshotId to compare with the current document",
      run: ({ target, fromSnapshotId, toSnapshotId }, { runtime: service }, signal) => service.history.diff({ target, fromSnapshotId, ...(toSnapshotId ? { toSnapshotId } : {}) }, signal),
    }),
    snapshot: action({
      schema: z.object({
        target: DOCUMENT_TARGET_SCHEMA,
        expectedRevision: REVISION_EXPECTATION_SCHEMA,
        operationId: z.string().trim().min(1).max(128).optional(),
        reason: z.string().trim().max(500).optional(),
      }).strict(),
      run: ({ target, expectedRevision, operationId, reason }, { runtime: service, actor }, signal) =>
        service.history.create({ target, expectedRevision, operationId: operationId ?? randomUUID(), ...(reason ? { reason } : {}) }, actor, signal),
    }),
    undo: action({
      schema: z.object({
        target: DOCUMENT_TARGET_SCHEMA,
        expectedRevision: REVISION_EXPECTATION_SCHEMA,
        steps: z.number().int().min(1).max(50).default(1),
        operationId: z.string().trim().min(1).max(128).optional(),
      }).strict(),
      destructive: true,
      note: "restores the version before the current one; repeat to keep going back",
      run: ({ target, expectedRevision, steps, operationId }, { runtime: service, actor }, signal) =>
        service.history.undo({ target, expectedRevision, steps, operationId: operationId ?? randomUUID() }, actor, signal),
    }),
    restore: action({
      schema: z.object({
        target: DOCUMENT_TARGET_SCHEMA,
        snapshotId: z.string().trim().min(1).max(256),
        expectedRevision: REVISION_EXPECTATION_SCHEMA,
        operationId: z.string().trim().min(1).max(128).optional(),
      }).strict(),
      destructive: true,
      run: ({ target, snapshotId, expectedRevision, operationId }, { runtime: service, actor }, signal) =>
        service.history.restore({ target, snapshotId, expectedRevision, operationId: operationId ?? randomUUID() }, actor, signal),
    }),
  })

  registerActionTool(server, context, "underleaf_copy", "Copy a document between the project and the cloud. Copies are independent: nothing stays linked.", {
    to_cloud: action({
      schema: z.object({
        localTarget: LOCAL_TARGET_SCHEMA,
        profile: z.string().trim().min(1).max(64),
        operationId: z.string().trim().min(1).max(128).optional(),
      }).strict(),
      note: "creates a new cloud document",
      run: ({ localTarget, profile, operationId }, { runtime: service }, signal) =>
        service.copies.toCloud({ localTarget, profile, operationId: operationId ?? randomUUID() }, signal),
    }),
    to_file: action({
      schema: z.object({
        cloudTarget: CLOUD_TARGET_SCHEMA,
        destinationPath: z.string().trim().min(1).max(4096),
        overwrite: z.boolean().default(false),
      }).strict(),
      note: "writes a self-contained .underleaf file",
      run: async ({ cloudTarget, destinationPath, overwrite }, { runtime: service }, signal) => {
        const destination = await resolveProjectPath(projectRoot, destinationPath, true)
        return service.copies.toFile({ cloudTarget, destinationPath: destination, overwrite }, signal)
      },
    }),
  })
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
