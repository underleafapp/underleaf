import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { writeAtomicFile, readBoundedFile } from "@underleaf/runtime-node/files/io"
import { resolveProjectPath } from "@underleaf/runtime-node/files/paths"
import { DOCUMENT_TARGET_SCHEMA, REVISION_EXPECTATION_SCHEMA } from "@underleaf/contracts/agent/targets"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import { action, registerActionTool } from "./action-tool"
import { actorForMcp } from "./common"
import { OPERATION_ID } from "./shared"

const TARGET = { target: DOCUMENT_TARGET_SCHEMA }
const MUTATION = { ...TARGET, expectedRevision: REVISION_EXPECTATION_SCHEMA, operationId: OPERATION_ID }
const ASSET_ID = z.string().trim().min(1).max(512)
const SOURCE = {
  sourcePath: z.string().trim().min(1).max(4096),
  mimeType: z.string().trim().min(1).max(256).optional(),
  fileName: z.string().trim().min(1).max(512).optional(),
}

export function registerAssetTools(server: McpServer, runtime: UnderleafAgentRuntime, projectRoot: string): void {
  const context = { runtime, actor: actorForMcp(runtime) }

  registerActionTool(server, context, "underleaf_asset",
    "Save, add, replace and remove a document's image, drawing and media assets; file paths stay inside the project root (list: underleaf_read asset_list).", {
      list: action({
        schema: z.object({
          ...TARGET,
          cursor: z.string().max(1024).optional(),
          limit: z.number().int().min(1).max(100).default(50),
        }).strict(),
        readOnly: true,
        run: ({ target, cursor, limit }, { runtime: service }, signal) => service.assets.list({
          target, ...(cursor === undefined ? {} : { cursor }), limit,
        }, signal),
      }),
      read: action({
        schema: z.object({
          ...TARGET,
          assetId: ASSET_ID,
          destinationPath: z.string().trim().min(1).max(4096),
          overwrite: z.boolean().default(false),
        }).strict(),
        note: "saves bytes to destinationPath, returns path and sha256",
        run: async ({ target, assetId, destinationPath, overwrite }, { runtime: service }, signal) => {
          const { asset, bytes } = await service.assets.read({ target, assetId }, signal)
          const outputPath = await resolveProjectPath(projectRoot, destinationPath, true)
          const sha256 = await writeAtomicFile(outputPath, bytes, { overwrite, signal })
          return { asset, path: outputPath, sha256, byteLength: bytes.byteLength }
        },
      }),
      add: action({
        schema: z.object({ ...MUTATION, nodeId: z.string().trim().min(1).max(256), ...SOURCE }).strict(),
        note: "attach a local file to a media node",
        run: async ({ target, expectedRevision, operationId, nodeId, sourcePath, mimeType, fileName }, { runtime: service, actor }, signal) => {
          const inputPath = await resolveProjectPath(projectRoot, sourcePath)
          const bytes = await readBoundedFile(inputPath, DOCUMENT_POLICY.maxRequestBytes, signal)
          return service.assets.add({
            target, expectedRevision, operationId: operationId ?? randomUUID(), nodeId,
            mimeType: mimeType ?? inferMimeType(sourcePath),
            ...(fileName ? { fileName } : {}),
            bytes,
          }, actor, signal)
        },
      }),
      replace: action({
        schema: z.object({ ...MUTATION, assetId: ASSET_ID, ...SOURCE }).strict(),
        run: async ({ target, expectedRevision, operationId, assetId, sourcePath, mimeType, fileName }, { runtime: service, actor }, signal) => {
          const inputPath = await resolveProjectPath(projectRoot, sourcePath)
          const bytes = await readBoundedFile(inputPath, DOCUMENT_POLICY.maxRequestBytes, signal)
          return service.assets.replace({
            target, expectedRevision, operationId: operationId ?? randomUUID(), assetId,
            mimeType: mimeType ?? inferMimeType(sourcePath),
            ...(fileName ? { fileName } : {}),
            bytes,
          }, actor, signal)
        },
      }),
      remove: action({
        schema: z.object({ ...MUTATION, assetId: ASSET_ID }).strict(),
        destructive: true,
        note: "also removes the owning media element",
        run: ({ target, expectedRevision, operationId, assetId }, { runtime: service, actor }, signal) => service.assets.remove({
          target, expectedRevision, operationId: operationId ?? randomUUID(), assetId,
        }, actor, signal),
      }),
    })
}

function inferMimeType(filePath: string): string {
  const extension = filePath.replaceAll("\\", "/").split("/").at(-1)?.split(".").at(-1)?.toLowerCase()
  const types: Readonly<Record<string, string>> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml",
    mp4: "video/mp4", mp3: "audio/mpeg", wav: "audio/wav", pdf: "application/pdf",
  }
  return extension ? types[extension] ?? "application/octet-stream" : "application/octet-stream"
}
