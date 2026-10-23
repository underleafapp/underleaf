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
  return parseTargetString(requiredFlag(args, "target"), flagValue(args, "profile"), flagValue(args, "root"))
}

export function parseTargetString(value: string, profileOverride?: string, localRoot?: string): DocumentTarget {
  const separator = value.indexOf(":")
  if (separator < 1) throw new CliInputError("Target must use cloud:<id>, file:<path>, or live:<connection>/<id>.")
  const kind = value.slice(0, separator)
  const identity = value.slice(separator + 1)

  if (kind === "cloud") {
    const profileFlag = profileOverride
    const split = identity.indexOf("/")
    const embeddedProfile = split > 0 ? identity.slice(0, split) : undefined
    if (profileFlag && embeddedProfile && profileFlag !== embeddedProfile) {
      throw new CliInputError(`Cloud target profile '${embeddedProfile}' conflicts with '--profile ${profileFlag}'.`)
    }
    const profile = profileFlag ?? embeddedProfile
    const documentId = embeddedProfile ? identity.slice(split + 1) : identity
    if (!profile) throw new CliInputError("Cloud targets require '--profile' or cloud:<profile>/<document-id>.")
    if (!documentId) throw new CliInputError("A cloud document ID is required.")
    return { kind: "cloud", profile, documentId }
  }

  if (kind === "file" || kind === "local") {
    if (!identity) throw new CliInputError("A local document path is required.")
    return { kind: "local", path: resolve(localRoot ?? process.cwd(), identity) }
  }

  if (kind === "live") {
    const split = identity.indexOf("/")
    if (split <= 0 || split === identity.length - 1) throw new CliInputError("Live targets require live:<connection-id>/<document-id>.")
    return { kind: "live", connectionId: identity.slice(0, split), documentId: identity.slice(split + 1) }
  }
  throw new CliInputError(`Unsupported target kind '${kind}'.`)
}

export function parseRevisionExpectation(args: ParsedArguments, target: DocumentTarget): RevisionExpectation {
  const revision = flagValue(args, "expect-revision")
  const versionInput = flagValue(args, "expect-version")
  const fileDigest = flagValue(args, "file-digest")
  const serverVersion = versionInput === undefined ? undefined : Number(versionInput)
  if (versionInput !== undefined && (!Number.isSafeInteger(serverVersion) || (serverVersion as number) < 1)) {
    throw new CliInputError("Option '--expect-version' must be a positive integer.")
  }
  const expectation: RevisionExpectation = {
    ...(revision === undefined ? {} : { revision }),
    ...(serverVersion === undefined ? {} : { serverVersion }),
    ...(fileDigest === undefined ? {} : { fileDigest }),
  }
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
      if (key === "bytes" || key === "deviceCode" || key === "accessToken" || key === "refreshToken") continue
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
