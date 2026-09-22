import { z } from "zod"
import {
  documentContentSchema,
  publishingSchema,
  variableSchema,
} from "../../utils/document-validation"
import type { DocumentContent, PublishingSettings, VariableDefinition } from "../types"
import type { AgentMessage } from "../model-types"

/**
 * Durable artifacts are deliberately versioned independently from the turn
 * row.  This keeps R2 contents restartable when the worker is replaced while
 * making malformed or cross-turn payloads fail closed at the repository
 * boundary.
 */
export const TURN_ARTIFACT_VERSION = 1 as const

export type TurnArtifactKind = "staged-snapshot" | "provider-context"

export interface StagedSnapshotArtifact {
  title: string
  content: DocumentContent
  publishing: PublishingSettings
  variables: VariableDefinition[]
  cloudVersion: number
  digest: string
  initialContent?: DocumentContent
  initialTitle?: string
  initialPublishing?: PublishingSettings
  initialVariables?: VariableDefinition[]
  userRequest?: string
  initialDigest?: string
  compiledDigest?: string
  compileAttempts?: number
}

export type ProviderContextArtifact = AgentMessage[]

const stagedSnapshotArtifactSchema = z.object({
  title: z.string().max(500),
  content: documentContentSchema,
  publishing: publishingSchema,
  variables: variableSchema.array(),
  cloudVersion: z.number().int().nonnegative(),
  digest: z.string().min(1).max(128),
  initialContent: documentContentSchema.optional(),
  initialTitle: z.string().max(500).optional(),
  initialPublishing: publishingSchema.optional(),
  initialVariables: variableSchema.array().optional(),
  userRequest: z.string().max(100_000).optional(),
  initialDigest: z.string().min(1).max(128).optional(),
  compiledDigest: z.string().min(1).max(128).optional(),
  compileAttempts: z.number().int().nonnegative().max(20).optional(),
}).strict()

const providerContextPartSchema = z.object({
  id: z.string().optional(),
  type: z.string(),
  text: z.string().optional(),
  name: z.string().optional(),
  toolName: z.string().optional(),
  args: z.record(z.string(), z.unknown()).optional(),
  result: z.unknown().optional(),
  input: z.record(z.string(), z.unknown()).optional(),
  output: z.unknown().optional(),
  toolCallId: z.string().optional(),
  url: z.string().optional(),
  contentType: z.string().optional(),
  filename: z.string().optional(),
  data: z.string().optional(),
}).passthrough()

const providerContextMessageSchema = z.object({
  id: z.string().optional(),
  turnId: z.string().optional(),
  createdAt: z.number().finite().optional(),
  role: z.enum(["user", "assistant", "tool"]),
  content: z.union([z.string(), z.array(providerContextPartSchema)]),
}).passthrough()

const providerContextArtifactSchema = z.array(providerContextMessageSchema).max(2_000)

const stagedSnapshotEnvelopeSchema = z.object({
  version: z.literal(TURN_ARTIFACT_VERSION),
  kind: z.literal("staged-snapshot"),
  payload: stagedSnapshotArtifactSchema,
}).strict()

const providerContextEnvelopeSchema = z.object({
  version: z.literal(TURN_ARTIFACT_VERSION),
  kind: z.literal("provider-context"),
  payload: providerContextArtifactSchema,
}).strict()

export type StagedSnapshotEnvelope = z.infer<typeof stagedSnapshotEnvelopeSchema>
export type ProviderContextEnvelope = z.infer<typeof providerContextEnvelopeSchema>

export class TurnArtifactError extends Error {
  readonly code: "INVALID_KEY" | "STORAGE_UNAVAILABLE" | "INVALID_PAYLOAD" | "STORAGE_READ_FAILED" | "STORAGE_WRITE_FAILED"

  constructor(
    code: TurnArtifactError["code"],
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options)
    this.name = "TurnArtifactError"
    this.code = code
  }
}

export interface TurnArtifactIdentity {
  userId: string
  sessionId: string
  turnId: string
}

function safeKeySegment(value: string, label: string): string {
  if (
    typeof value !== "string"
    || value.length === 0
    || value.length > 256
    || value === "."
    || value === ".."
    || /[\\/\u0000-\u001f\u007f]/.test(value)
    || value.trim() !== value
  ) {
    throw new TurnArtifactError("INVALID_KEY", `Invalid ${label} for turn artifact key`)
  }
  return value
}

export function turnArtifactKey(
  identity: TurnArtifactIdentity,
  kind: TurnArtifactKind,
): string {
  const userId = safeKeySegment(identity.userId, "userId")
  const sessionId = safeKeySegment(identity.sessionId, "sessionId")
  const turnId = safeKeySegment(identity.turnId, "turnId")
  const filename = kind === "staged-snapshot" ? "staged.json" : "provider-context.json"
  return `agent-checkpoints/${userId}/${sessionId}/${turnId}/${filename}`
}

export function validateTurnArtifactKey(key: string, kind: TurnArtifactKind): string {
  const parts = key.split("/")
  const expectedFilename = kind === "staged-snapshot" ? "staged.json" : "provider-context.json"
  if (parts.length !== 5 || parts[0] !== "agent-checkpoints" || parts[4] !== expectedFilename) {
    throw new TurnArtifactError("INVALID_KEY", `Invalid ${kind} turn artifact reference`)
  }
  safeKeySegment(parts[1], "userId")
  safeKeySegment(parts[2], "sessionId")
  safeKeySegment(parts[3], "turnId")
  return key
}

function parseEnvelope(value: unknown, kind: TurnArtifactKind): StagedSnapshotEnvelope | ProviderContextEnvelope {
  const parsed = kind === "staged-snapshot"
    ? stagedSnapshotEnvelopeSchema.safeParse(value)
    : providerContextEnvelopeSchema.safeParse(value)
  if (!parsed.success) {
    throw new TurnArtifactError(
      "INVALID_PAYLOAD",
      `Invalid ${kind} turn artifact: ${parsed.error.issues[0]?.message ?? "schema validation failed"}`,
    )
  }
  return parsed.data
}

function encodeEnvelope(kind: "staged-snapshot", payload: StagedSnapshotArtifact): StagedSnapshotEnvelope
function encodeEnvelope(kind: "provider-context", payload: ProviderContextArtifact): ProviderContextEnvelope
function encodeEnvelope(kind: TurnArtifactKind, payload: StagedSnapshotArtifact | ProviderContextArtifact): StagedSnapshotEnvelope | ProviderContextEnvelope {
  return parseEnvelope({ version: TURN_ARTIFACT_VERSION, kind, payload }, kind)
}

async function putArtifact(
  bucket: R2Bucket | undefined,
  key: string,
  envelope: StagedSnapshotEnvelope | ProviderContextEnvelope,
): Promise<void> {
  if (!bucket) throw new TurnArtifactError("STORAGE_UNAVAILABLE", "Turn artifact storage is unavailable")
  try {
    await bucket.put(key, JSON.stringify(envelope), {
      httpMetadata: { contentType: "application/json" },
    })
  } catch (error) {
    throw new TurnArtifactError("STORAGE_WRITE_FAILED", `Unable to write turn artifact ${key}`, { cause: error })
  }
}

async function getArtifact(
  bucket: R2Bucket | undefined,
  key: string,
  kind: TurnArtifactKind,
): Promise<StagedSnapshotEnvelope | ProviderContextEnvelope | null> {
  validateTurnArtifactKey(key, kind)
  if (!bucket) throw new TurnArtifactError("STORAGE_UNAVAILABLE", "Turn artifact storage is unavailable")
  let object: R2ObjectBody | null
  try {
    object = await bucket.get(key)
  } catch (error) {
    throw new TurnArtifactError("STORAGE_READ_FAILED", `Unable to read turn artifact ${key}`, { cause: error })
  }
  if (!object) return null

  let decoded: unknown
  try {
    decoded = JSON.parse(await object.text()) as unknown
  } catch (error) {
    throw new TurnArtifactError("INVALID_PAYLOAD", `Turn artifact ${key} is not valid JSON`, { cause: error })
  }
  return parseEnvelope(decoded, kind)
}

export async function saveStagedSnapshotArtifact(
  bucket: R2Bucket | undefined,
  identity: TurnArtifactIdentity,
  payload: StagedSnapshotArtifact,
): Promise<string> {
  const key = turnArtifactKey(identity, "staged-snapshot")
  await putArtifact(bucket, key, encodeEnvelope("staged-snapshot", payload))
  return key
}

export async function loadStagedSnapshotArtifact(
  bucket: R2Bucket | undefined,
  identity: TurnArtifactIdentity,
): Promise<StagedSnapshotArtifact | null> {
  const envelope = await getArtifact(bucket, turnArtifactKey(identity, "staged-snapshot"), "staged-snapshot") as StagedSnapshotEnvelope | null
  return envelope?.payload ?? null
}

export async function saveProviderContextArtifact(
  bucket: R2Bucket | undefined,
  identity: TurnArtifactIdentity,
  payload: ProviderContextArtifact,
): Promise<string> {
  const key = turnArtifactKey(identity, "provider-context")
  await putArtifact(bucket, key, encodeEnvelope("provider-context", payload))
  return key
}

export function validateProviderContextReference(
  key: string,
  expectedIdentity: TurnArtifactIdentity,
): string {
  const validatedKey = validateTurnArtifactKey(key, "provider-context")
  const expectedKey = turnArtifactKey(expectedIdentity, "provider-context")
  if (validatedKey !== expectedKey) {
    throw new TurnArtifactError("INVALID_KEY", "Provider context reference does not belong to the expected turn")
  }
  return validatedKey
}

export async function loadProviderContextArtifact(
  bucket: R2Bucket | undefined,
  identity: TurnArtifactIdentity,
): Promise<ProviderContextArtifact | null>
export async function loadProviderContextArtifact(
  bucket: R2Bucket | undefined,
  key: string,
  expectedIdentity: TurnArtifactIdentity,
): Promise<ProviderContextArtifact | null>
export async function loadProviderContextArtifact(
  bucket: R2Bucket | undefined,
  keyOrIdentity: string | TurnArtifactIdentity,
  expectedIdentity?: TurnArtifactIdentity,
): Promise<ProviderContextArtifact | null> {
  let key: string
  if (typeof keyOrIdentity === "string") {
    if (!expectedIdentity) {
      throw new TurnArtifactError("INVALID_KEY", "Provider context references require an expected turn identity")
    }
    key = validateProviderContextReference(keyOrIdentity, expectedIdentity)
  } else {
    key = turnArtifactKey(keyOrIdentity, "provider-context")
  }
  const envelope = await getArtifact(bucket, key, "provider-context") as ProviderContextEnvelope | null
  return envelope?.payload ?? null
}

/**
 * Load a provider context promoted from a previous turn.
 *
 * Session rows intentionally point at the last completed turn's context, so
 * callers cannot validate the reference against the currently running turn.
 * The reference is still validated as a turn-artifact key before reading;
 * this keeps arbitrary R2 paths out of the repository without pretending the
 * previous turn and current turn have the same identity.
 */
export async function loadProviderContextArtifactReference(
  bucket: R2Bucket | undefined,
  key: string,
  scope?: Pick<TurnArtifactIdentity, "userId" | "sessionId">,
): Promise<ProviderContextArtifact | null> {
  const validatedKey = validateTurnArtifactKey(key, "provider-context")
  if (scope) {
    const [, userId, sessionId] = validatedKey.split("/")
    if (userId !== scope.userId || sessionId !== scope.sessionId) {
      throw new TurnArtifactError("INVALID_KEY", "Provider context reference does not belong to the expected session")
    }
  }
  const envelope = await getArtifact(bucket, validatedKey, "provider-context") as ProviderContextEnvelope | null
  return envelope?.payload ?? null
}
