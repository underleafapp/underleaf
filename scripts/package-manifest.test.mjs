import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises"
import { createRequire } from "node:module"
import path from "node:path"
import os from "node:os"
import { readInstalledPackageManifest } from "./package-manifest.mjs"

test("resolves installed metadata when package exports hide package.json", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-package-manifest-"))
  try {
    const directory = path.join(root, "node_modules", "restricted-package")
    await mkdir(path.join(directory, "src"), { recursive: true })
    await writeFile(path.join(directory, "package.json"), JSON.stringify({
      name: "restricted-package", version: "1.2.3", exports: { ".": "./src/index.js" },
    }))
    await writeFile(path.join(directory, "src/index.js"), "module.exports = {}")
    const resolve = createRequire(path.join(root, "entry.cjs")).resolve
    assert.throws(() => resolve("restricted-package/package.json"), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" })
    assert.equal((await readInstalledPackageManifest("restricted-package", resolve)).version, "1.2.3")
    await writeFile(path.join(directory, "package.json"), JSON.stringify({ name: "restricted-package", version: null }))
    await assert.rejects(readInstalledPackageManifest("restricted-package", resolve), /no valid version/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("resolves the actual pinned Sharp dependency without bypassing its exports", async () => {
  const manifest = await readInstalledPackageManifest("sharp")
  assert.equal(manifest.name, "sharp")
  assert.equal(manifest.version, "0.35.0")
})
