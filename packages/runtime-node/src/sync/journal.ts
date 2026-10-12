import path from "node:path"
import { mkdir, readdir } from "node:fs/promises"
import { z } from "zod"
import { DOCUMENT_TARGET_SCHEMA } from "@underleaf/contracts/agent/targets"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { RuntimeError, hasErrorCode } from "../errors"
import { fileDigest, readBoundedFile, writeAtomicFile } from "../files/io"

const CLOUD_TARGET_SCHEMA = z.object({
  kind: z.literal("cloud"),
  profile: z.string().trim().min(1).max(64),
  documentId: z.string().trim().min(1).max(500),
}).strict()

export const SYNC_BINDING_SCHEMA = z.object({
  version: z.literal(1),
  cloudTarget: CLOUD_TARGET_SCHEMA,
  principalId: z.string().trim().min(1).max(256),
  apiOrigin: z.string().url(),
  baseRevision: z.string().trim().min(1).max(1000),
  serverVersion: z.number().int().positive(),
  baseLocalRevision: z.string().trim().min(1).max(1000),
  baseFileDigest: z.string().regex(/^[a-f0-9]{64}$/),
  updatedAt: z.string().datetime(),
}).strict()
export type SyncBinding = z.infer<typeof SYNC_BINDING_SCHEMA>

const INTENT_SCHEMA = z.object({
  version: z.literal(1),
  operationId: z.string().trim().min(1).max(128),
  requestHash: z.string().regex(/^[a-f0-9]{64}$/),
  kind: z.enum(["pull", "push"]),
  phase: z.enum(["prepared", "remote-committed", "complete", "conflicted"]),
  localTarget: z.object({ kind: z.literal("local"), path: z.string().min(1) }).strict(),
  cloudTarget: CLOUD_TARGET_SCHEMA.optional(),
  createProfile: z.string().trim().min(1).max(64).optional(),
  principalId: z.string().trim().min(1).max(256),
  apiOrigin: z.string().url(),
  beforeFileDigest: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  afterFileDigest: z.string().regex(/^[a-f0-9]{64}$/),
  document: UNDERLEAF_DOCUMENT_SCHEMA,
  documentRevision: z.string().trim().min(1).max(1000),
  localRevision: z.string().trim().min(1).max(1000),
  expectedRevision: z.object({ revision: z.string().optional(), serverVersion: z.number().int().positive().optional(), fileDigest: z.string().optional() }).strict().optional(),
  resultTarget: DOCUMENT_TARGET_SCHEMA.optional(),
  serverVersion: z.number().int().positive().optional(),
  assetIds: z.array(z.string().min(1).max(1024)).max(100).default([]),
}).strict()
export type SyncIntent = z.infer<typeof INTENT_SCHEMA>

const encode = (value: unknown) => new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`)
const operationKey = (operationId: string) => fileDigest(new TextEncoder().encode(operationId))

export function syncDirectory(file: string): string {
  return path.join(path.dirname(file), `.${path.basename(file)}.sync`)
}

export function bindingPath(file: string): string {
  return `${file}.link.json`
}

export function intentPath(file: string, operationId: string): string {
  return path.join(syncDirectory(file), `${operationKey(operationId)}.json`)
}

export async function readBinding(file: string): Promise<SyncBinding | null> {
  try {
    const bytes = await readBoundedFile(bindingPath(file), 64_000)
    let value: unknown
    try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) }
    catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "The sync link is corrupt; preserve it before reconnecting this document.", { cause }) }
    const parsed = SYNC_BINDING_SCHEMA.safeParse(value)
    if (!parsed.success) throw new RuntimeError("STORAGE_UNAVAILABLE", "The sync link is invalid; preserve it before reconnecting this document.", { details: { issues: parsed.error.issues } })
    return parsed.data
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return null
    throw error
  }
}

export async function writeBinding(file: string, value: SyncBinding): Promise<void> {
  const parsed = SYNC_BINDING_SCHEMA.parse(value)
  await writeAtomicFile(bindingPath(file), encode(parsed), { overwrite: true })
}

async function readIntent(file: string): Promise<SyncIntent | null> {
  try {
    const bytes = await readBoundedFile(file, 200 * 1024 * 1024)
    let value: unknown
    try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) }
    catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "A sync recovery record is corrupt. Preserve it before continuing.", { cause }) }
    const parsed = INTENT_SCHEMA.safeParse(value)
    if (!parsed.success) throw new RuntimeError("STORAGE_UNAVAILABLE", "A sync recovery record is invalid. Preserve it before continuing.", { details: { issues: parsed.error.issues } })
    return parsed.data
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return null
    throw error
  }
}

export async function readOperation(file: string, operationId: string): Promise<SyncIntent | null> {
  return readIntent(intentPath(file, operationId))
}

export async function listUnfinished(file: string): Promise<SyncIntent[]> {
  const directory = syncDirectory(file)
  let names: string[]
  try { names = await readdir(directory) }
  catch (error) { if (hasErrorCode(error, "ENOENT")) return []; throw error }
  const intents: SyncIntent[] = []
  for (const name of names) {
    if (!/^[a-f0-9]{64}\.json$/.test(name)) continue
    const intent = await readIntent(path.join(directory, name))
    if (intent && intent.phase !== "complete" && intent.phase !== "conflicted") intents.push(intent)
  }
  return intents
}

export async function saveIntent(file: string, intent: SyncIntent): Promise<SyncIntent> {
  const parsed = INTENT_SCHEMA.parse(intent)
  const directory = syncDirectory(file)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await writeAtomicFile(intentPath(file, parsed.operationId), encode(parsed), { overwrite: true })
  return parsed
}

export function documentState(document: UnderleafDocument) {
  return {
    content: document.content,
    title: document.title,
    publishing: document.publishing,
    variables: document.variables,
  }
}

export function cloudTarget(target: DocumentTarget): Extract<DocumentTarget, { kind: "cloud" }> {
  if (target.kind !== "cloud") throw new RuntimeError("WRONG_TARGET", "Sync requires a cloud document target.")
  return target
}
