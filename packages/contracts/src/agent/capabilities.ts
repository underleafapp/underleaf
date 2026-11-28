import { z } from "zod"
import { AGENT_API_VERSION } from "./operations"
import { DOCUMENT_TARGET_KIND_SCHEMA } from "./targets"
import { DOCUMENT_POLICY } from "../config/policy"

export const OPERATION_CAPABILITY_SCHEMA = z.object({
  id: z.string().min(1).max(128),
  description: z.string().min(1).max(1000),
  targets: z.array(DOCUMENT_TARGET_KIND_SCHEMA).min(1).max(3),
  mutates: z.boolean(),
  destructive: z.boolean(),
  requiredCapabilities: z.array(z.string().min(1).max(128)).max(32),
  maxPayloadBytes: z.number().int().positive().max(DOCUMENT_POLICY.maxRequestBytes),
  inputSchema: z.record(z.string(), z.unknown()).optional(),
  inputExample: z.unknown().optional(),
}).strict()

export type OperationCapability = z.infer<typeof OPERATION_CAPABILITY_SCHEMA>

export const CAPABILITY_MANIFEST_SCHEMA = z.object({
  apiVersion: z.literal(AGENT_API_VERSION),
  document: z.object({
    format: z.literal("UnderleafDocument"),
    version: z.literal(2),
    schemaRevision: z.literal(2),
    maxNodes: z.number().int().positive(),
    maxDepth: z.number().int().positive(),
  }).strict(),
  operations: z.array(OPERATION_CAPABILITY_SCHEMA).max(500),
  limits: z.object({
    maxBatchOperations: z.number().int().positive(),
    maxReadBytes: z.number().int().positive(),
    maxReadItems: z.number().int().positive(),
  }).strict(),
  /** Recommended block set for a kind of document, e.g. academic papers. */
  authoring: z.object({
    profile: z.literal("academic"),
    blocks: z.array(z.object({ type: z.string().min(1).max(64), use: z.string().min(1).max(500) }).strict()).max(100),
    avoid: z.array(z.string().min(1).max(64)).max(100),
    guidance: z.array(z.string().min(1).max(500)).max(50),
  }).strict().optional(),
}).strict()

export type CapabilityManifest = z.infer<typeof CAPABILITY_MANIFEST_SCHEMA>
