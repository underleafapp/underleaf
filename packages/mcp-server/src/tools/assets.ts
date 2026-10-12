import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { writeAtomicFile, readBoundedFile } from "@underleaf/runtime-node/files/io"
import { resolveProjectPath } from "@underleaf/runtime-node/files/paths"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA } from "@underleaf/contracts/agent/targets"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import { actorForMcp, registerMcpTool } from "./common"

const ASSET_MUTATION = { readOnlyHint: false, openWorldHint: false } as const

export function registerAssetTools(server: McpServer, runtime: UnderleafAgentRuntime, projectRoot: string): void {
  const context = { runtime, actor: actorForMcp(runtime) }

  registerMcpTool(server, context, "underleaf_assets_list", "List paginated image, drawing, and media assets attached to a selected document.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    cursor: z.string().max(1024).optional(),
    limit: z.number().int().min(1).max(100).default(50),
  }).strict(), ({ target, cursor, limit }, { runtime: service }, signal) => service.assets.list({
    target,
    ...(cursor === undefined ? {} : { cursor }),
    limit,
  }, signal), { readOnlyHint: true, openWorldHint: false })

  registerMcpTool(server, context, "underleaf_asset_read", "Save an asset into the configured project directory and return its local path and integrity metadata.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    assetId: z.string().trim().min(1).max(512),
    destinationPath: z.string().trim().min(1).max(4096),
    overwrite: z.boolean().default(false),
  }).strict(), async ({ target, assetId, destinationPath, overwrite }, { runtime: service }, signal) => {
    const { asset, bytes } = await service.assets.read({ target, assetId }, signal)
    const outputPath = await resolveProjectPath(projectRoot, destinationPath, true)
    const sha256 = await writeAtomicFile(outputPath, bytes, { overwrite, signal })
    return { asset, path: outputPath, sha256, byteLength: bytes.byteLength }
  }, { readOnlyHint: false, openWorldHint: false })

  registerMcpTool(server, context, "underleaf_asset_add", "Attach a bounded local file as a native document asset using a revision-checked operation.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
    nodeId: z.string().trim().min(1).max(256),
    sourcePath: z.string().trim().min(1).max(4096),
    mimeType: z.string().trim().min(1).max(256).optional(),
    fileName: z.string().trim().min(1).max(512).optional(),
  }).strict(), async ({ target, expectedRevision, operationId, nodeId, sourcePath, mimeType, fileName }, { runtime: service, actor }, signal) => {
    const inputPath = await resolveProjectPath(projectRoot, sourcePath)
    const bytes = await readBoundedFile(inputPath, DOCUMENT_POLICY.maxRequestBytes, signal)
    return service.assets.add({
      target,
      expectedRevision,
      operationId: operationId ?? randomUUID(),
      nodeId,
      mimeType: mimeType ?? inferMimeType(sourcePath),
      ...(fileName ? { fileName } : {}),
      bytes,
    }, actor, signal)
  }, ASSET_MUTATION)

  registerMcpTool(server, context, "underleaf_asset_replace", "Replace a document asset from a bounded local file using revision and receipt checks.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
    assetId: z.string().trim().min(1).max(512),
    sourcePath: z.string().trim().min(1).max(4096),
    mimeType: z.string().trim().min(1).max(256).optional(),
    fileName: z.string().trim().min(1).max(512).optional(),
  }).strict(), async ({ target, expectedRevision, operationId, assetId, sourcePath, mimeType, fileName }, { runtime: service, actor }, signal) => {
    const inputPath = await resolveProjectPath(projectRoot, sourcePath)
    const bytes = await readBoundedFile(inputPath, DOCUMENT_POLICY.maxRequestBytes, signal)
    return service.assets.replace({
      target,
      expectedRevision,
      operationId: operationId ?? randomUUID(),
      assetId,
      mimeType: mimeType ?? inferMimeType(sourcePath),
      ...(fileName ? { fileName } : {}),
      bytes,
    }, actor, signal)
  }, ASSET_MUTATION)

  registerMcpTool(server, context, "underleaf_asset_remove", "Remove a selected media element and its owned asset with a revision-checked operation.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    expectedRevision: REVISION_EXPECTATION_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
    assetId: z.string().trim().min(1).max(512),
  }).strict(), ({ target, expectedRevision, operationId, assetId }, { runtime: service, actor }, signal) => service.assets.remove({
    target,
    expectedRevision,
    operationId: operationId ?? randomUUID(),
    assetId,
  }, actor, signal), ASSET_MUTATION)
}

function inferMimeType(filePath: string): string {
  const extension = filePath.replaceAll("\\", "/").split("/").at(-1)?.split(".").at(-1)?.toLowerCase()
  const types: Readonly<Record<string, string>> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml",
    mp4: "video/mp4", mp3: "audio/mpeg", wav: "audio/wav", pdf: "application/pdf",
  }
  return extension ? types[extension] ?? "application/octet-stream" : "application/octet-stream"
}
