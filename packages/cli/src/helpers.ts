import { open, type FileHandle } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { resolve } from "node:path"
import { resolveProjectPath } from "@underleaf/runtime-node/files/paths"
import { DOCUMENT_POLICY } from "@underleaf/contracts/config/policy"
import { validateTargetRevisionPair, type DocumentTarget, type RevisionExpectation } from "@underleaf/contracts/agent/targets"
import { CliInputError, flagValue, requiredFlag, type ParsedArguments } from "./arguments"

const DEFAULT_INPUT_LIMIT = DOCUMENT_POLICY.maxRequestBytes
export type BoundedInputFileHandle = Pick<FileHandle, "read" | "stat">

export function parseDocumentTarget(args: ParsedArguments): DocumentTarget {
  return parseTargetString(requiredFlag(args, "target"), flagValue(args, "root"))
}

/** A local file, written `file:<path>` (or `local:<path>`, or just the path), resolved against the project root. */
export function parseTargetString(value: string, localRoot?: string): DocumentTarget {
  const identity = /^(?:file|local):/.test(value) ? value.slice(value.indexOf(":") + 1) : value
  if (!identity) throw new CliInputError("A local document path is required.")
  return { kind: "local", path: resolve(localRoot ?? process.cwd(), identity) }
}

export function parseRevisionExpectation(args: ParsedArguments, target: DocumentTarget): RevisionExpectation {
  const fileDigest = flagValue(args, "file-digest")
  const expectation: RevisionExpectation = fileDigest === undefined ? {} : { fileDigest }
  const problem = validateTargetRevisionPair(target, expectation)
  if (problem) throw new CliInputError(problem)
  return expectation
}

export function operationId(args: ParsedArguments): string {
  return flagValue(args, "operation-id") ?? randomUUID()
}

export async function readBoundedInputFile(inputPath: string, maxBytes = DEFAULT_INPUT_LIMIT): Promise<Uint8Array> {
  const handle = await open(resolve(inputPath), "r")
  try {
    return await readBoundedHandle(handle, maxBytes)
  } finally {
    await handle.close()
  }
}

/** Read until EOF while tolerating short reads from files, pipes, and platform filesystems. */
export async function readBoundedHandle(handle: BoundedInputFileHandle, maxBytes: number): Promise<Uint8Array> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > DEFAULT_INPUT_LIMIT) {
    throw new CliInputError(`Input file limit must be between 1 and ${DEFAULT_INPUT_LIMIT} bytes.`)
  }
  const metadata = await handle.stat()
  if (metadata.size > maxBytes) throw new CliInputError(`Input file exceeds the ${maxBytes}-byte limit.`)

  const buffer = Buffer.alloc(maxBytes + 1)
  let bytesRead = 0
  while (bytesRead < buffer.byteLength) {
    const result = await handle.read(buffer, bytesRead, buffer.byteLength - bytesRead, bytesRead)
    if (result.bytesRead === 0) break
    bytesRead += result.bytesRead
    if (bytesRead > maxBytes) throw new CliInputError(`Input file exceeds the ${maxBytes}-byte limit.`)
  }
  return buffer.slice(0, bytesRead)
}

export async function readJsonInput(inputPath: string, maxBytes = DEFAULT_INPUT_LIMIT): Promise<unknown> {
  const bytes = await readBoundedInputFile(inputPath, maxBytes)
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown
  } catch {
    throw new CliInputError(`Input file '${inputPath}' must contain valid UTF-8 JSON.`)
  }
}

export function redactBinary(value: unknown): unknown {
  if (value instanceof Uint8Array) return { byteLength: value.byteLength }
  if (Array.isArray(value)) return value.map(redactBinary)
  if (value && typeof value === "object") {
    const result: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      if (key === "bytes") continue
      result[key] = redactBinary(item)
    }
    return result
  }
  return value
}

/** Resolve an output relative to the configured project and enforce its filesystem boundary. */
export function resolveCliOutputPath(args: ParsedArguments, value: string): Promise<string> {
  return resolveProjectPath(flagValue(args, "root") ?? process.cwd(), value, true)
}
