import path from "node:path"
import { readdir, readFile, mkdir, cp, realpath, stat, writeFile } from "node:fs/promises"

export async function collectReleaseLicenses({ root, directory, inputs, nodeLicense }) {
  const packages = new Map()
  async function register(packageDirectory) {
    const resolved = await realpath(packageDirectory)
    const manifest = JSON.parse(await readFile(path.join(resolved, "package.json"), "utf8"))
    if (!manifest.name || !manifest.version || manifest.name.startsWith("@underleaf/")) return
    packages.set(`${manifest.name}@${manifest.version}`, { manifest, directory: resolved })
  }
  for (const input of inputs) {
    let parent = path.dirname(path.resolve(root, input))
    while (parent !== root && parent !== path.dirname(parent)) {
      try { await register(parent); break } catch (error) { if (error.code !== "ENOENT") throw error }
      parent = path.dirname(parent)
    }
  }
  const visited = new Set()
  async function visit(parent) {
    const resolved = await realpath(parent)
    if (visited.has(resolved)) return
    visited.add(resolved)
    if (!(await stat(resolved)).isDirectory()) return
    const entries = await readdir(resolved, { withFileTypes: true })
    if (entries.some(entry => entry.name === "package.json")) await register(resolved)
    for (const entry of entries) if (entry.isDirectory() || entry.isSymbolicLink()) await visit(path.join(resolved, entry.name))
  }
  await visit(path.join(directory, "lib/node_modules"))
  const destination = path.join(directory, "licenses")
  await mkdir(destination)
  const inventory = []
  for (const [id, item] of [...packages].sort(([a], [b]) => a.localeCompare(b))) {
    const licenseFiles = (await readdir(item.directory)).filter(entry => /^(license|licence|notice|copying)([._-]|$)/i.test(entry))
    const name = id.replaceAll("/", "-")
    for (const entry of licenseFiles) await cp(path.join(item.directory, entry), path.join(destination, `${name}-${entry}`), { recursive: true })
    inventory.push({ name: item.manifest.name, version: item.manifest.version, license: item.manifest.license ?? "SEE PACKAGE LICENSE", files: licenseFiles.map(entry => `${name}-${entry}`) })
  }
  await writeFile(path.join(destination, "node-LICENSE.txt"), nodeLicense)
  await writeFile(path.join(destination, "THIRD-PARTY.json"), JSON.stringify(inventory, null, 2))
}
