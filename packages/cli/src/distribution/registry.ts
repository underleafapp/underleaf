import { createHash } from "node:crypto"
import { gunzipSync } from "node:zlib"
import { NPM_MAIN_PACKAGE } from "./build-info"

const DEFAULT_REGISTRY = "https://registry.npmjs.org"
const MAX_TARBALL_BYTES = 512 * 1024 * 1024

export type Fetch = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<Response>

export interface RegistryOptions {
  fetch?: Fetch
  signal?: AbortSignal
  env?: NodeJS.ProcessEnv
}

export class DistributionError extends Error {
  readonly retryable: boolean
  constructor(readonly code: "CAPABILITY_UNAVAILABLE" | "INVALID_INPUT", message: string, options: { retryable?: boolean; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = "DistributionError"
    this.retryable = options.retryable ?? false
  }
}

/** `UNDERLEAF_NPM_REGISTRY` overrides the public registry (mirrors, tests). */
export function registryUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env.UNDERLEAF_NPM_REGISTRY?.trim() || DEFAULT_REGISTRY).replace(/\/+$/, "")
}

async function getJson(url: string, options: RegistryOptions): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await (options.fetch ?? fetch)(url, { headers: { accept: "application/json" }, ...(options.signal ? { signal: options.signal } : {}) })
  } catch (cause) {
    throw new DistributionError("CAPABILITY_UNAVAILABLE", `Could not reach the npm registry (${url}).`, { retryable: true, cause })
  }
  if (!response.ok) throw new DistributionError("CAPABILITY_UNAVAILABLE", `The npm registry answered ${response.status} for ${url}.`, { retryable: response.status >= 500 })
  const value: unknown = await response.json()
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new DistributionError("CAPABILITY_UNAVAILABLE", `The npm registry returned an unexpected response for ${url}.`)
  return value as Record<string, unknown>
}

/** The version npm installs for `underleaf@latest`. */
export async function latestVersion(options: RegistryOptions = {}): Promise<string> {
  const manifest = await getJson(`${registryUrl(options.env)}/${NPM_MAIN_PACKAGE}/latest`, options)
  if (typeof manifest.version !== "string") throw new DistributionError("CAPABILITY_UNAVAILABLE", "The npm registry did not report a version for Underleaf.")
  return manifest.version
}

/**
 * Download one platform package from the registry, check it against the
 * registry's sha512 integrity, and return the executable inside it.
 */
export async function downloadExecutable(npmPackage: string, version: string, options: RegistryOptions = {}): Promise<Uint8Array> {
  const manifest = await getJson(`${registryUrl(options.env)}/${npmPackage}/${encodeURIComponent(version)}`, options)
  const dist = manifest.dist as { tarball?: unknown; integrity?: unknown } | undefined
  if (typeof dist?.tarball !== "string" || typeof dist.integrity !== "string" || !dist.integrity.startsWith("sha512-")) {
    throw new DistributionError("CAPABILITY_UNAVAILABLE", `The npm registry has no verifiable download for ${npmPackage}@${version}.`)
  }
  let response: Response
  try {
    response = await (options.fetch ?? fetch)(dist.tarball, options.signal ? { signal: options.signal } : undefined)
  } catch (cause) {
    throw new DistributionError("CAPABILITY_UNAVAILABLE", `Could not download ${npmPackage}@${version}.`, { retryable: true, cause })
  }
  if (!response.ok) throw new DistributionError("CAPABILITY_UNAVAILABLE", `Downloading ${npmPackage}@${version} failed with ${response.status}.`, { retryable: response.status >= 500 })
  const tarball = new Uint8Array(await response.arrayBuffer())
  if (tarball.byteLength > MAX_TARBALL_BYTES) throw new DistributionError("CAPABILITY_UNAVAILABLE", `${npmPackage}@${version} is larger than expected.`)
  const actual = `sha512-${createHash("sha512").update(tarball).digest("base64")}`
  if (actual !== dist.integrity) throw new DistributionError("CAPABILITY_UNAVAILABLE", `${npmPackage}@${version} did not match the registry's checksum; nothing was changed.`)
  return extractExecutable(gunzipSync(tarball))
}

/** Read `package/bin/underleaf[.exe]` out of an npm tarball (ustar). */
export function extractExecutable(tar: Uint8Array): Uint8Array {
  const decoder = new TextDecoder()
  const text = (start: number, length: number) => decoder.decode(tar.subarray(start, start + length)).replace(/\0.*$/s, "")
  let offset = 0
  while (offset + 512 <= tar.byteLength) {
    const name = text(offset, 100)
    if (!name) break
    const prefix = text(offset + 345, 155)
    const size = Number.parseInt(text(offset + 124, 12).trim() || "0", 8)
    const type = text(offset + 156, 1)
    const path = prefix ? `${prefix}/${name}` : name
    const body = offset + 512
    if ((type === "" || type === "0") && /^package\/bin\/underleaf(\.exe)?$/.test(path)) return tar.slice(body, body + size)
    offset = body + Math.ceil(size / 512) * 512
  }
  throw new DistributionError("CAPABILITY_UNAVAILABLE", "The downloaded package does not contain the Underleaf executable.")
}
