import path from "node:path"
import { readdir, realpath, stat } from "node:fs/promises"
import { createReadStream } from "node:fs"
import { createHash } from "node:crypto"

export async function digestFile(file) {
  const hash = createHash("sha256")
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest("hex")
}

/** Follow package-manager links but reject any files outside the release. */
export async function releaseFiles(directory, { hash = true } = {}) {
  const root = await realpath(directory)
  const files = []
  async function visit(relative, ancestors) {
    const resolved = await realpath(path.join(root, relative))
    if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) throw new Error(`Escaping release path: ${relative}`)
    const info = await stat(resolved)
    if (info.isDirectory()) {
      if (ancestors.has(resolved)) throw new Error(`Cyclic release link: ${relative}`)
      const next = new Set([...ancestors, resolved])
      for (const entry of (await readdir(resolved)).sort()) await visit(path.posix.join(relative, entry), next)
    } else if (info.isFile()) {
      if (relative !== "release-manifest.json") files.push({ path: relative, byteLength: info.size, ...(hash ? { sha256: await digestFile(resolved) } : {}) })
    } else throw new Error(`Unsupported release entry: ${relative}`)
  }
  await visit("", new Set())
  return files
}
