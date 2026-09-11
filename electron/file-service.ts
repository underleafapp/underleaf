import { randomBytes } from "node:crypto"
import { realpathSync } from "node:fs"
import path from "node:path"

export interface FileServiceFs {
  readFileText(filePath: string): Promise<string>
  writeFileText(filePath: string, data: string): Promise<void>
  listFileNames(dir: string): Promise<string[]>
  unlink(filePath: string): Promise<void>
  rm(filePath: string, options: { recursive: boolean; force: boolean }): Promise<void>
  mkdirSync(dir: string): void
  stat(filePath: string): Promise<{ isFile: boolean } | null>
}

export interface FileCapability {
  token: string
  root: string
  expiresAt: number
  kind: "root" | "path"
}

export interface CapabilityFileService {
  issueRoot(root: string, ttlMs?: number): FileCapability
  issuePath(filePath: string, ttlMs?: number): FileCapability
  revoke(token: string): void
  requirePath(token: string, target: string): string
  readText(token: string, target: string): Promise<string>
  writeText(token: string, target: string, data: string): Promise<void>
  listNames(token: string, target: string): Promise<string[]>
  unlink(token: string, target: string): Promise<void>
  remove(token: string, target: string): Promise<void>
  mkdir(token: string, target: string): void
}

export interface CapabilityFileServiceOptions {
  roots: readonly string[]
  fs: FileServiceFs
  ttlMs?: number
  now?: () => number
  token?: () => string
}

/**
 * Capability-scoped filesystem access for native commands. A token carries a
 * single explicit root and expires; command handlers never need access to
 * updater, terminal, or window ports to perform file operations.
 */
export function createCapabilityFileService(options: CapabilityFileServiceOptions): CapabilityFileService {
  const now = options.now ?? (() => Date.now())
  const defaultTtl = Math.max(1, Math.floor(options.ttlMs ?? 5 * 60_000))
  const tokenFactory = options.token ?? (() => randomBytes(24).toString("base64url"))
  const allowedRoots = options.roots.map(resolveExistingPath)
  const capabilities = new Map<string, FileCapability>()

  const issue = (root: string, kind: FileCapability["kind"], ttlMs = defaultTtl): FileCapability => {
    const resolved = resolveExistingPath(root)
    if (resolved.includes("\0")) throw new Error("Invalid path")
    const token = tokenFactory()
    const capability = { token, root: resolved, expiresAt: now() + Math.max(1, ttlMs), kind }
    capabilities.set(token, capability)
    return capability
  }

  const requirePath = (token: string, target: string): string => {
    const capability = capabilities.get(token)
    if (!capability || capability.expiresAt <= now()) {
      if (capability) capabilities.delete(token)
      throw new Error("File capability expired or unknown")
    }
    if (typeof target !== "string" || target === "" || target.includes("\0")) {
      throw new Error("Invalid path")
    }
    const resolved = resolveExistingPath(target)
    const permitted = capability.kind === "path"
      ? resolved === capability.root
      : isInside(capability.root, resolved)
    if (!permitted) throw new Error("Access denied: path is outside the capability root")
    return resolved
  }

  return {
    issueRoot: (root, ttlMs) => {
      const resolved = resolveExistingPath(root)
      if (!allowedRoots.some((allowed) => isInside(allowed, resolved))) {
        throw new Error("Access denied: root is not an authorized application root")
      }
      return issue(resolved, "root", ttlMs)
    },
    issuePath: (filePath, ttlMs) => issue(filePath, "path", ttlMs),
    revoke: (token) => { capabilities.delete(token) },
    requirePath,
    readText: (token, target) => options.fs.readFileText(requirePath(token, target)),
    writeText: (token, target, data) => options.fs.writeFileText(requirePath(token, target), data),
    listNames: (token, target) => options.fs.listFileNames(requirePath(token, target)),
    unlink: (token, target) => options.fs.unlink(requirePath(token, target)),
    remove: (token, target) => options.fs.rm(requirePath(token, target), { recursive: true, force: true }),
    mkdir: (token, target) => options.fs.mkdirSync(requirePath(token, target)),
  }
}

function isInside(base: string, target: string): boolean {
  const normalizedBase = path.resolve(base)
  const normalizedTarget = path.resolve(target)
  return normalizedTarget === normalizedBase || normalizedTarget.startsWith(normalizedBase + path.sep)
}

function resolveExistingPath(target: string): string {
  const resolved = path.resolve(target)
  let current = resolved
  while (true) {
    try {
      const real = realpathSync.native(current)
      return path.join(real, path.relative(current, resolved))
    } catch {
      const parent = path.dirname(current)
      if (parent === current) return resolved
      current = parent
    }
  }
}
