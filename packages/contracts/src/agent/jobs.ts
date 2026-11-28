import { z } from "zod"
import { DIAGNOSTIC_SCHEMA } from "./results"

export const JOB_STATUS_SCHEMA = z.enum(["queued", "running", "succeeded", "failed", "cancelled"])
export type JobStatus = z.infer<typeof JOB_STATUS_SCHEMA>

export const ARTIFACT_HANDLE_SCHEMA = z.object({
  id: z.string().min(1).max(256),
  name: z.string().min(1).max(512),
  mimeType: z.string().min(1).max(256),
  byteLength: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
  expiresAt: z.string().datetime().optional(),
}).strict()

export type ArtifactHandle = z.infer<typeof ARTIFACT_HANDLE_SCHEMA>

export const JOB_STATUS_RESULT_SCHEMA = z.object({
  jobId: z.string().min(1).max(256),
  status: JOB_STATUS_SCHEMA,
  progress: z.object({ completed: z.number().nonnegative(), total: z.number().positive(), message: z.string().max(1000).optional() }).strict().optional(),
  diagnostics: z.array(DIAGNOSTIC_SCHEMA).max(1000).default([]),
  artifacts: z.array(ARTIFACT_HANDLE_SCHEMA).max(100).default([]),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  canCancel: z.boolean(),
  reviewId: z.string().min(1).max(256).optional(),
  provenance: z.object({
    documentId: z.string().min(1).max(500), revision: z.string().min(1).max(1000),
    rendererVersion: z.string().min(1).max(256), fontCatalogVersion: z.string().max(256).optional(), templateVersion: z.string().max(256).optional(),
    assets: z.array(z.object({
      nodeId: z.string().trim().min(1).max(500),
      assetId: z.string().trim().min(1).max(512),
      sha256: z.string().regex(/^[a-f0-9]{64}$/i),
    }).strict()).max(10_000).optional(),
  }).strict().optional(),
}).strict()

export type JobStatusResult = z.infer<typeof JOB_STATUS_RESULT_SCHEMA>
