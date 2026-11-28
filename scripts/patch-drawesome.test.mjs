import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import {
  assertDrawesomeContract,
  DRAWESOME_INTEGRITY,
  DRAWESOME_VERSION,
  PATCHED_SHA256,
  sha256,
} from "./patch-drawesome.mjs"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

test("drawesome patch is pinned and has the expected patched behavior", () => {
  const rootPackage = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
  const installedPackage = JSON.parse(readFileSync(join(root, "node_modules", "drawesome", "package.json"), "utf8"))
  const lockText = readFileSync(join(root, "bun.lock"), "utf8")

  assert.equal(rootPackage.dependencies.drawesome, DRAWESOME_VERSION)
  assert.equal(installedPackage.version, DRAWESOME_VERSION)
  assert.ok(lockText.includes(DRAWESOME_INTEGRITY))
  assertDrawesomeContract({ rootPackage, installedPackage, lockText })

  for (const [file, expectedHash] of Object.entries(PATCHED_SHA256)) {
    const source = readFileSync(join(root, "node_modules", "drawesome", "dist", file), "utf8")
    assert.equal(sha256(source), expectedHash, `${file} checksum`)
  }

  const esm = readFileSync(join(root, "node_modules", "drawesome", "dist", "index.js"), "utf8")
  const cjs = readFileSync(join(root, "node_modules", "drawesome", "dist", "index.cjs"), "utf8")
  assert.match(esm, /previewRaf/)
  assert.match(esm, /stopImmediatePropagation/)
  assert.match(esm, /rgba\(0,0,0,0\.9\)/)
  assert.match(cjs, /smooth\[smooth\.length - 1\] = points\[points\.length - 1\]/)
})

test("drawesome patch rejects a dependency upgrade before writing", () => {
  const rootPackage = { dependencies: { drawesome: DRAWESOME_VERSION } }
  const installedPackage = { version: "0.1.2" }

  assert.throws(
    () => assertDrawesomeContract({ rootPackage, installedPackage, lockText: DRAWESOME_INTEGRITY }),
    /expected drawesome 0\.1\.1, found 0\.1\.2/,
  )
})
