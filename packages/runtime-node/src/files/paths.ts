import path from "node:path"
import { lstat, realpath } from "node:fs/promises"
import { RuntimeError, hasErrorCode } from "../errors"

function assertContained(root: string, candidate: string): void {
  const relative = path.relative(root, candidate)
  if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new RuntimeError("FORBIDDEN", "The path is outside the configured project root.")
  }
}

/** Resolve existing ancestors before accepting paths, including new output files. */
export async function resolveProjectPath(root: string, input: string, allowMissing = false): Promise<string> {
  if (!input || input.includes("\0")) throw new RuntimeError("INVALID_INPUT", "Provide a valid file path.")
  const lexicalRoot = path.resolve(root)
  const canonicalRoot = await realpath(root)
  const candidate = path.isAbsolute(input) ? path.resolve(input) : path.resolve(lexicalRoot, input)
  const isWithinConfiguredRoot = (value: string) => {
    try {
      assertContained(lexicalRoot, value)
      return true
    } catch {
      return false
    }
  }
  const isWithinCanonicalRoot = (value: string) => {
    try {
      assertContained(canonicalRoot, value)
      return true
    } catch {
      return false
    }
  }
  if (!isWithinConfiguredRoot(candidate) && !isWithinCanonicalRoot(candidate)) {
    throw new RuntimeError("FORBIDDEN", `The path is outside the configured project root (${lexicalRoot}). Use a path inside it, or restart the server with a different --root.`)
  }
  let ancestor = candidate
  const missing: string[] = []
  for (;;) {
    try {
      const resolved = await realpath(ancestor)
      assertContained(canonicalRoot, resolved)
      const result = path.join(resolved, ...[...missing].reverse())
      assertContained(canonicalRoot, result)
      if (!allowMissing && missing.length > 0) throw new RuntimeError("TARGET_NOT_FOUND", "The requested file does not exist.")
      return result
    } catch (error) {
      if (!hasErrorCode(error, "ENOENT")) throw error
      const parent = path.dirname(ancestor)
      if (parent === ancestor) throw new RuntimeError("TARGET_NOT_FOUND", "The requested path could not be resolved.")
      missing.push(path.basename(ancestor))
      ancestor = parent
    }
  }
}

export async function assertRegularFile(file: string): Promise<void> {
  const stat = await lstat(file)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new RuntimeError("INVALID_INPUT", "A regular file is required.")
}
