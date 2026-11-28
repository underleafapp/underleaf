import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, mkdir, writeFile, readFile, readlink, realpath, rm, cp, symlink } from "node:fs/promises"
import path from "node:path"
import os from "node:os"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { manageInstallation, verifyRelease } from "./cli-installation.mjs"
import { releaseFiles } from "./release-files.mjs"

const run = promisify(execFile)
async function fixture(root, version) {
  const directory = path.join(root, `release ${version}`)
  await mkdir(path.join(directory, "runtime"), { recursive: true })
  await mkdir(path.join(directory, "lib"))
  const executable = path.join(directory, "runtime", process.platform === "win32" ? "node.exe" : "node")
  if (process.platform === "win32") await cp(process.execPath, executable)
  else await writeFile(executable, `#!/bin/sh\nexec '${process.execPath.replaceAll("'", "'\\''")}' "$@"\n`, { mode: 0o755 })
  await writeFile(path.join(directory, "lib/main.js"), `process.stdout.write(${JSON.stringify(version)})`)
  await writeFile(path.join(directory, "lib/installation.json"), "{}")
  await writeFile(path.join(directory, "release-manifest.json"), JSON.stringify({ version: 1, release: `underleaf-${version}`, target: `${process.platform}-${process.arch}`, files: await releaseFiles(directory) }))
  return directory
}

test("installed launcher survives updates and rollback; non-Windows uninstall preserves user data", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-installer-"))
  try {
    const first = await fixture(root, "1")
    const second = await fixture(root, "2")
    const prefix = path.join(root, "Underleaf installation 文档")
    const result = await manageInstallation({ releaseDirectory: first, prefix })
    const execute = async () => process.platform === "win32"
      ? (await run(path.join(prefix, "bootstrap/node.exe"), [path.join(prefix, "launcher.mjs")])).stdout
      : (await run(result.command, [], { env: { PATH: "/usr/bin:/bin" } })).stdout
    assert.equal(await execute(), "1")
    await manageInstallation({ releaseDirectory: second, prefix })
    assert.equal(await execute(), "2")
    await manageInstallation({ action: "rollback", prefix })
    assert.equal(await execute(), "1")
    await writeFile(path.join(prefix, "my-document.underleaf"), "document stays")
    if (process.platform !== "win32") {
      await manageInstallation({ action: "uninstall", prefix })
      assert.equal(await readFile(path.join(prefix, "my-document.underleaf"), "utf8"), "document stays")
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("installed internal links remain relative after the release source is removed and survive rollback", { skip: process.platform === "win32" }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-installer-links-"))
  try {
    const first = await fixture(root, "1")
    await symlink("main.js", path.join(first, "lib/current.js"))
    await writeFile(path.join(first, "release-manifest.json"), JSON.stringify({ version: 1, release: "underleaf-1", target: `${process.platform}-${process.arch}`, files: await releaseFiles(first) }))
    const prefix = path.join(root, "installed")
    await manageInstallation({ releaseDirectory: first, prefix })
    await rm(first, { recursive: true })
    const installed = path.join(prefix, "versions/underleaf-1")
    assert.equal(await readlink(path.join(installed, "lib/current.js")), "main.js")
    assert.equal(await realpath(path.join(installed, "lib/current.js")), path.join(await realpath(installed), "lib/main.js"))
    await verifyRelease(installed)
    await manageInstallation({ releaseDirectory: await fixture(root, "2"), prefix })
    await manageInstallation({ action: "rollback", prefix })
    assert.equal((await manageInstallation({ action: "status", prefix })).current, "underleaf-1")
    assert.equal(await readFile(path.join(installed, "lib/current.js"), "utf8"), 'process.stdout.write("1")')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("Windows uninstall through the installed bootstrap finishes and preserves user data", { skip: process.platform !== "win32" }, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-installer-windows-"))
  let cleanupStatusFile
  try {
    const release = await fixture(root, "1")
    const prefix = path.join(root, "installed")
    await manageInstallation({ releaseDirectory: release, prefix })
    await writeFile(path.join(prefix, "my-document.underleaf"), "document stays")
    // The invoked process uses prefix/bootstrap/node.exe, so successful cleanup
    // proves the helper waits until Windows releases the executable image.
    const output = await run(path.join(prefix, "bootstrap/node.exe"), [path.join(prefix, "manage.mjs"), "uninstall", "--prefix", prefix], { timeout: 30_000 })
    const scheduled = JSON.parse(output.stdout)
    assert.equal(scheduled.uninstallScheduled, true)
    cleanupStatusFile = scheduled.statusFile
    let status
    const deadline = Date.now() + 30_000
    do {
      try { status = JSON.parse(await readFile(cleanupStatusFile, "utf8")) }
      catch (error) { if (error.code !== "ENOENT") throw error }
      if (status?.status === "completed" || status?.status === "failed") break
      await new Promise(resolve => setTimeout(resolve, 100))
    } while (Date.now() < deadline)
    assert.equal(status?.status, "completed", `Windows cleanup did not complete: ${JSON.stringify(status)}`)
    assert.equal(await readFile(path.join(prefix, "my-document.underleaf"), "utf8"), "document stays")
    await assert.rejects(readFile(path.join(prefix, "installation.json")), error => error.code === "ENOENT")
    await assert.rejects(readFile(path.join(prefix, "bootstrap/node.exe")), error => error.code === "ENOENT")
  } finally {
    if (cleanupStatusFile) await rm(cleanupStatusFile, { force: true })
    await rm(root, { recursive: true, force: true })
  }
})

test("damaged updates never change the active release; unrelated directories are rejected", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-installer-"))
  try {
    const release = await fixture(root, "1")
    const prefix = path.join(root, "installed")
    await manageInstallation({ releaseDirectory: release, prefix })
    await writeFile(path.join(release, "lib/main.js"), "damaged")
    await assert.rejects(manageInstallation({ releaseDirectory: release, prefix }), /damaged/)
    assert.equal((await manageInstallation({ action: "status", prefix })).current, "underleaf-1")
    const unrelated = path.join(root, "unrelated")
    await mkdir(unrelated)
    await writeFile(path.join(unrelated, "notes.txt"), "keep")
    await assert.rejects(manageInstallation({ action: "uninstall", prefix: unrelated }), /already contains/)
    assert.equal(await readFile(path.join(unrelated, "notes.txt"), "utf8"), "keep")
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("release inventory rejects escaping links and unlisted executable files", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-installer-"))
  try {
    const release = await fixture(root, "1")
    await writeFile(path.join(release, "lib/unlisted.js"), "unexpected")
    await assert.rejects(verifyRelease(release), /missing from its manifest/)
    await rm(path.join(release, "lib/unlisted.js"))
    await writeFile(path.join(root, "outside.js"), "outside")
    await symlink(path.join(root, "outside.js"), path.join(release, "lib/unlisted.js"))
    await assert.rejects(verifyRelease(release), /Escaping release path/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("reclaims an abandoned installer lock without touching an active owner", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "underleaf-installer-"))
  try {
    const release = await fixture(root, "1")
    const prefix = path.join(root, "installed")
    await manageInstallation({ releaseDirectory: release, prefix })
    const lock = path.join(prefix, ".install.lock")
    await mkdir(lock)
    // macOS/Linux/Windows process identifiers do not reach the signed 32-bit maximum.
    await writeFile(path.join(lock, "owner-2147483647-abandoned"), "")
    assert.equal((await manageInstallation({ action: "status", prefix })).current, "underleaf-1")
    await mkdir(lock)
    await writeFile(path.join(lock, `owner-${process.pid}-active`), "")
    await assert.rejects(manageInstallation({ action: "status", prefix }), /Another installer owns/)
    assert.equal(await readFile(path.join(lock, `owner-${process.pid}-active`), "utf8"), "")
  } finally { await rm(root, { recursive: true, force: true }) }
})
