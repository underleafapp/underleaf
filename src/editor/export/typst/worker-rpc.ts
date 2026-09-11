import { z } from "zod"
import type { CompileResult } from "@/lib/typst"
import type { EngineStatus } from "@/lib/compile-store"
import type { SerializeDocumentResult } from "./serialize-document"
import type { SourceMapEntry, TypstSerializeOptions, Value } from "./types"

export const TYPST_WORKER_PROTOCOL_VERSION = 1 as const

export interface WorkerImage {
  id: string
  name: string
  type: string
  buffer: ArrayBuffer
}

export interface WorkerAsset {
  nodeId: string
  id: string
  ext: string
}

export type WorkerPrepareOptions = Pick<TypstSerializeOptions, "title" | "publishing" | "variables">

export type WorkerRequest =
  | { type: "warm"; id: number }
  | { type: "compile"; id: number; source: string; images: WorkerImage[]; sourceMap?: SourceMapEntry[] }
  | { type: "prepare"; id: number; value: Value; options: WorkerPrepareOptions; assets: WorkerAsset[] }
  | { type: "equation"; id: number; equation: string; isBlock: boolean }
  | { type: "cancel"; id: number }
  | { type: "health"; id: number }
  | { type: "version"; id: number }
  | { type: "dispose"; id: number }

export interface WorkerError {
  name: string
  message: string
  kind?: string
  details?: string
  sourceMap?: SourceMapEntry[]
  elapsedMs?: number
  initWaitMs?: number
  engineWasReady?: boolean
  diagnostics?: CompileResult["diagnostics"]
}

export type WorkerResult = CompileResult | SerializeDocumentResult | { pdf: Uint8Array<ArrayBuffer> } | { version: number } | { status: EngineStatus; progress: number | null }

export interface WorkerResponse {
  id: number
  ok: boolean
  result?: WorkerResult
  error?: WorkerError
}

export type WorkerNotification =
  | { type: "engine_state"; status: EngineStatus; progress: number | null }
  | { type: "started"; id: number }

const sourceMapEntrySchema = z.object({ blockId: z.string(), startLine: z.number().int(), endLine: z.number().int() })
const imageSchema = z.object({ id: z.string(), name: z.string(), type: z.string(), buffer: z.instanceof(ArrayBuffer) })
const assetSchema = z.object({ nodeId: z.string(), id: z.string(), ext: z.string() })
const prepareOptionsSchema = z.object({ title: z.string().optional(), publishing: z.record(z.string(), z.unknown()).optional(), variables: z.array(z.object({ key: z.string(), value: z.string() })).optional() })

const workerRequestSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("warm"), id: z.number().int() }),
  z.object({ type: z.literal("compile"), id: z.number().int(), source: z.string(), images: z.array(imageSchema), sourceMap: z.array(sourceMapEntrySchema).optional() }),
  z.object({ type: z.literal("prepare"), id: z.number().int(), value: z.unknown(), options: prepareOptionsSchema, assets: z.array(assetSchema) }),
  z.object({ type: z.literal("equation"), id: z.number().int(), equation: z.string(), isBlock: z.boolean() }),
  z.object({ type: z.literal("cancel"), id: z.number().int() }),
  z.object({ type: z.literal("health"), id: z.number().int() }),
  z.object({ type: z.literal("version"), id: z.number().int() }),
  z.object({ type: z.literal("dispose"), id: z.number().int() }),
])

const workerErrorSchema = z.object({
  name: z.string(), message: z.string(), kind: z.string().optional(), details: z.string().optional(),
  sourceMap: z.array(sourceMapEntrySchema).optional(), elapsedMs: z.number().optional(), initWaitMs: z.number().optional(),
  engineWasReady: z.boolean().optional(), diagnostics: z.array(z.object({ severity: z.enum(["error", "warning", "info"]), message: z.string() }).passthrough()).optional(),
})

const workerResponseSchema = z.discriminatedUnion("ok", [
  z.object({ id: z.number().int(), ok: z.literal(true), result: z.unknown().optional() }),
  z.object({ id: z.number().int(), ok: z.literal(false), error: workerErrorSchema }),
])

const workerNotificationSchema = z.union([
  z.object({ type: z.literal("engine_state"), status: z.enum(["idle", "loading", "ready"]), progress: z.number().nullable() }),
  z.object({ type: z.literal("started"), id: z.number().int() }),
])

export function parseWorkerRequest(value: unknown): WorkerRequest | undefined {
  const parsed = workerRequestSchema.safeParse(value)
  return parsed.success ? parsed.data as WorkerRequest : undefined
}

export function parseWorkerResponse(value: unknown): WorkerResponse | undefined {
  const parsed = workerResponseSchema.safeParse(value)
  return parsed.success ? parsed.data as WorkerResponse : undefined
}

export function parseWorkerNotification(value: unknown): WorkerNotification | undefined {
  const parsed = workerNotificationSchema.safeParse(value)
  return parsed.success ? parsed.data as WorkerNotification : undefined
}
