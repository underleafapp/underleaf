import path from "node:path"
import { mkdir } from "node:fs/promises"
import { z } from "zod"
import type { AiTurnSummary } from "@underleaf/application-core/runtime-workflows"
import { AI_TURN_SUMMARY_SCHEMA } from "@underleaf/application-core/runtime-workflows"
import type { OperationResult } from "@underleaf/contracts/agent/results"
import { OPERATION_RESULT_SCHEMA } from "@underleaf/contracts/agent/results"
import { agentStartRequestSchema } from "@underleaf/contracts/agent/protocol"
import { REVISION_EXPECTATION_SCHEMA } from "@underleaf/contracts/agent/targets"
import { digest } from "@underleaf/document-core/digest"
import { RuntimeError, hasErrorCode } from "../errors"
import { fileDigest, publishFileUnderLock, readBoundedFile, writeAtomicFile } from "../files/io"
import { withFileLock } from "../files/lock"

const cloudTargetSchema = z.object({ kind: z.literal("cloud"), profile: z.string().min(1).max(64), documentId: z.string().min(1).max(500) }).strict()
const storedAiTurnSchema = z.object({
  version: z.literal(1),
  profile: z.string().min(1).max(64),
  target: cloudTargetSchema,
  operationId: z.string().min(1).max(128),
  requestHash: z.string().regex(/^[a-f0-9]{64}$/),
  sessionId: z.string().min(1).max(256),
  turnId: z.string().min(1).max(256),
  expectedRevision: REVISION_EXPECTATION_SCHEMA.optional(),
  baseDraftVersion: z.number().int().nonnegative(),
  baseDigest: z.string().regex(/^[a-f0-9]{8}$/i),
  recoveryEventId: z.number().int().nonnegative().optional(),
  startRequest: agentStartRequestSchema.optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  resumeToken: z.string().min(1).optional(),
  resumeHandle: z.string().min(1).max(256).optional(),
  pendingResume: z.object({
    requestHash: z.string().regex(/^[a-f0-9]{64}$/),
    resumeHandle: z.string().min(1).max(256),
    type: z.enum(["answer", "compile_result", "continue"]),
  }).strict().optional(),
  resumeReceipts: z.array(z.object({
    requestHash: z.string().regex(/^[a-f0-9]{64}$/),
    resumeHandle: z.string().min(1).max(256),
    type: z.enum(["answer", "compile_result", "continue"]),
    summary: AI_TURN_SUMMARY_SCHEMA,
  }).strict()).max(100).optional(),
  summary: AI_TURN_SUMMARY_SCHEMA.optional(),
  appliedOperationId: z.string().min(1).max(128).optional(),
  appliedResult: OPERATION_RESULT_SCHEMA.optional(),
}).strict()

export type StoredAiTurn = z.infer<typeof storedAiTurnSchema>
export type NewAiTurn = Omit<StoredAiTurn, "version" | "summary" | "resumeToken" | "resumeHandle" | "pendingResume" | "resumeReceipts" | "appliedOperationId" | "appliedResult" | "recoveryEventId">

function decode(bytes: Uint8Array): StoredAiTurn {
  try { return storedAiTurnSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))) }
  catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "The saved AI recovery state is invalid. Preserve it before repairing the local state.", { cause }) }
}

/** Private local journal for stable AI identities and server resume credentials. */
export class AiTurnStore {
  constructor(readonly directory: string) {}

  private async file(profile: string, sessionId: string, turnId: string): Promise<string> {
    const key = await digest({ profile, sessionId, turnId })
    return path.join(this.directory, "ai", "turns", `${key}.json`)
  }

  private async readFile(file: string): Promise<{ turn: StoredAiTurn; bytes: Uint8Array } | null> {
    try {
      const bytes = await readBoundedFile(file, 12_000_000)
      return { turn: decode(bytes), bytes }
    } catch (cause) {
      if (hasErrorCode(cause, "ENOENT")) return null
      throw cause
    }
  }

  async get(profile: string, sessionId: string, turnId: string): Promise<StoredAiTurn | null> {
    const value = await this.readFile(await this.file(profile, sessionId, turnId))
    return value?.turn ?? null
  }

  async create(input: NewAiTurn, signal?: AbortSignal): Promise<{ turn: StoredAiTurn; created: boolean }> {
    const file = await this.file(input.profile, input.sessionId, input.turnId)
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
    const turn = storedAiTurnSchema.parse({ version: 1, ...input })
    try {
      await writeAtomicFile(file, new TextEncoder().encode(JSON.stringify(turn)), { signal })
      return { turn, created: true }
    } catch (cause) {
      if (!(cause instanceof RuntimeError) || cause.code !== "CONFLICT") throw cause
      const current = await this.get(input.profile, input.sessionId, input.turnId)
      if (!current) throw new RuntimeError("STORAGE_UNAVAILABLE", "The AI recovery journal changed while it was being created.")
      return { turn: current, created: false }
    }
  }

  async update(
    profile: string,
    sessionId: string,
    turnId: string,
    update: (current: StoredAiTurn) => StoredAiTurn,
    signal?: AbortSignal,
  ): Promise<StoredAiTurn> {
    const file = await this.file(profile, sessionId, turnId)
    return withFileLock(file, async () => {
      const current = await this.readFile(file)
      if (!current) throw new RuntimeError("TARGET_NOT_FOUND", "The local AI recovery record does not exist.")
      const next = storedAiTurnSchema.parse(update(current.turn))
      const bytes = new TextEncoder().encode(JSON.stringify(next))
      await publishFileUnderLock(file, bytes, { overwrite: true, expectedDigest: fileDigest(current.bytes), signal })
      return next
    }, { signal, timeoutMs: 10_000 })
  }

  async withSubmissionLock<T>(
    profile: string,
    sessionId: string,
    turnId: string,
    operation: () => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const file = await this.file(profile, sessionId, turnId)
    return withFileLock(`${file}.submission`, operation, { signal, timeoutMs: 30_000 })
  }
}

export function assertSameRequest(turn: StoredAiTurn, requestHash: string): void {
  if (turn.requestHash !== requestHash) throw new RuntimeError("OPERATION_ID_REUSED", "This AI operation ID was already used with different arguments.")
}

export function storeSummary(turn: StoredAiTurn, summary: AiTurnSummary): StoredAiTurn {
  return { ...turn, summary, updatedAt: summary.updatedAt }
}

export type { OperationResult }
