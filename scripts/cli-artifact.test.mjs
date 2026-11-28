import { test } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import os from "node:os"
import { createHash } from "node:crypto"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { extractVerifiedReleaseArchive } from "./cli-artifact.mjs"
import { releaseFiles } from "./release-files.mjs"

const run = promisify(execFile)

async function createArchive(root, releaseName = "underleaf-1.2.3-test-x64") {
  const release = path.join(root, releaseName)
  await mkdir(path.join(release, "runtime"), { recursive: true })
  await mkdir(path.join(release, "lib"))
  const runtime = path.join(release, "runtime", process.platform === "win32" ? "node.exe" : "node")
  await writeFile(runtime, "fixture runtime")
  await writeFile(path.join(release, "lib/main.js"), "process.exit(0)\n")
  await writeFile(path.join(release, "lib/installation.json"), "{}\n")
  await writeFile(path.join(release, "release-manifest.json"), JSON.stringify({
    version: 1,
    release: releaseName,
    target: `${process.platform}-${process.arch}`,
    files: await releaseFiles(release),
  }))
  const archive = path.join(root, `${releaseName}.tar.gz`)
  await run("tar", ["-czf", archive, "-C", root, releaseName])
  const checksum = createHash("sha256").update(await readFile(archive)).digest("hex")
  await writeFile(`${archive}.sha256`, `${checksum}  ${path.basename(archive)}\n`)
  return archive
}

test("extracts only a checksummed release and removes its temporary directory", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-artifact-test-"))
  try {
    const archive = await createArchive(root)
    const extracted = await extractVerifiedReleaseArchive(archive)
    const temporaryRoot = path.dirname(extracted.directory)
    assert.equal((await stat(path.join(extracted.directory, "lib/main.js"))).isFile(), true)
    await extracted.cleanup()
    await assert.rejects(stat(temporaryRoot), error => error.code === "ENOENT")
    await extracted.cleanup()
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("rejects a changed archive before extraction", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-artifact-test-"))
  try {
    const archive = await createArchive(root)
    await writeFile(archive, "changed")
    await assert.rejects(extractVerifiedReleaseArchive(archive), /checksum does not match/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("rejects an archive whose top-level directory differs from its expected release", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-artifact-test-"))
  try {
    const archive = await createArchive(root, "underleaf-unexpected-test-x64")
    await assert.rejects(
      extractVerifiedReleaseArchive(archive, { expectedRelease: "underleaf-expected-test-x64" }),
      /unsafe or unexpected path/,
    )
  } finally { await rm(root, { recursive: true, force: true }) }
})
