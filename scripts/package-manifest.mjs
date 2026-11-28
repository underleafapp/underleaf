import path from "node:path"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)

/** Find installed metadata even when a package's exports hide package.json. */
export async function readInstalledPackageManifest(name, resolver = require.resolve) {
  let directory = path.dirname(resolver(name))
  for (;;) {
    try {
      const manifest = JSON.parse(await readFile(path.join(directory, "package.json"), "utf8"))
      if (manifest.name === name) {
        if (typeof manifest.version !== "string" || manifest.version.length === 0) {
          throw new Error(`Installed package ${name} has no valid version.`)
        }
        return manifest
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error
    }
    const parent = path.dirname(directory)
    if (parent === directory) throw new Error(`Cannot find installed metadata for ${name}.`)
    directory = parent
  }
}
