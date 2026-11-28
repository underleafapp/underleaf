import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, writeFile, readFile, symlink, rm } from "node:fs/promises"
import path from "node:path"
import os from "node:os"
import { collectReleaseLicenses } from "./release-licenses.mjs"

test("collects bundled and symlinked packages while skipping executable file links and directory cycles", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-license-inventory-"))
  try {
    const release = path.join(root, "release")
    const modules = path.join(release, "lib", "node_modules")
    const dependency = path.join(modules, ".bun", "dependency@1.0.0", "node_modules", "dependency")
    const bundled = path.join(root, "node_modules", "bundled")
    for (const [directory, name] of [[dependency, "dependency"], [bundled, "bundled"]]) {
      await mkdir(path.join(directory, "src"), { recursive: true })
      await writeFile(path.join(directory, "package.json"), JSON.stringify({ name, version: "1.0.0", license: "MIT" }))
      await writeFile(path.join(directory, "LICENSE"), `${name} license`)
      await writeFile(path.join(directory, "src", "index.js"), "module.exports = {}")
    }
    await mkdir(path.join(modules, ".bin"))
    await symlink(dependency, path.join(modules, "dependency"), process.platform === "win32" ? "junction" : "dir")
    await symlink(path.join(dependency, "src", "index.js"), path.join(modules, ".bin", "dependency"), "file")
    await symlink(dependency, path.join(dependency, "cycle"), process.platform === "win32" ? "junction" : "dir")
    await collectReleaseLicenses({ root, directory: release, inputs: ["node_modules/bundled/src/index.js"], nodeLicense: "Official Node license" })
    const licenses = path.join(release, "licenses")
    const inventory = JSON.parse(await readFile(path.join(licenses, "THIRD-PARTY.json"), "utf8"))
    assert.deepEqual(inventory.map(item => item.name), ["bundled", "dependency"])
    for (const item of inventory) {
      assert.equal(item.files.length, 1)
      assert.equal(await readFile(path.join(licenses, item.files[0]), "utf8"), `${item.name} license`)
    }
    assert.equal(await readFile(path.join(licenses, "node-LICENSE.txt"), "utf8"), "Official Node license")
  } finally { await rm(root, { recursive: true, force: true }) }
})
