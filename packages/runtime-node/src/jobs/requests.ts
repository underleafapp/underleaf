import { z } from "zod"
import { DOCUMENT_TARGET_SCHEMA } from "@underleaf/contracts/agent/targets"
import { RENDER_FORMATS } from "@underleaf/contracts/render-formats"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { IMPORT_DESTINATION_SCHEMA } from "@underleaf/application-core/import"

const encodedBytes = z.string().max(180_000_000).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/)
const scope = { root: z.string().min(1).max(4096), directory: z.string().min(1).max(4096) }
export const JOB_REQUEST_SCHEMA = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("render"), ...scope,
    fontDirectory: z.string().min(1).max(4096), chromiumExecutablePath: z.string().min(1).max(4096).optional(), cacheDirectory: z.string().min(1).max(4096).optional(),
    target: DOCUMENT_TARGET_SCHEMA, format: z.enum(RENDER_FORMATS),
    options: z.record(z.string(), z.unknown()).optional(), pages: z.array(z.number().int().positive()).max(100).optional(), ppi: z.number().int().min(72).max(600).optional(),
    document: UNDERLEAF_DOCUMENT_SCHEMA, revision: z.string().min(1).max(1000),
    assets: z.array(z.object({ nodeId: z.string().min(1).max(500), assetId: z.string().min(1).max(512), mimeType: z.string().min(1).max(256), sha256: z.string().regex(/^[a-f0-9]{64}$/), bytes: encodedBytes, width: z.number().positive().optional(), height: z.number().positive().optional() }).strict()).max(100),
  }).strict(),
  z.object({
    kind: z.literal("import"), ...scope,
    fileName: z.string().min(1).max(4096), mimeType: z.string().max(256), bytes: encodedBytes,
    target: DOCUMENT_TARGET_SCHEMA.optional(), destination: IMPORT_DESTINATION_SCHEMA.optional(),
    principalId: z.string().min(1).max(256), options: z.record(z.string(), z.unknown()).optional(),
  }).strict(),
])
export type JobRequest = z.infer<typeof JOB_REQUEST_SCHEMA>
