import { afterEach, beforeEach, expect, it } from "vitest"
import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { readBoundedFile, writeAtomicFile, fileDigest } from "./io"
import { resolveProjectPath } from "./paths"
import { withFileLock } from "./lock"

let root: string
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), "underleaf-file-test-")) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })
it("rejects a new-file creation race without corrupting the winner", async () => {
  const file = path.join(root, "new.pdf")
  const outcomes = await Promise.allSettled([writeAtomicFile(file, new Uint8Array([1])), writeAtomicFile(file, new Uint8Array([2]))])
  expect(outcomes.filter(outcome => outcome.status === "fulfilled")).toHaveLength(1)
  expect([1, 2]).toContain((await readFile(file))[0])
})
it("compares the actual bytes before replacement", async () => {
  const file = path.join(root, "draft.underleaf")
  await writeFile(file, "original")
  const expectedDigest = fileDigest(await readFile(file))
  await writeFile(file, "changed")
  await expect(writeAtomicFile(file, new Uint8Array([3]), { expectedDigest })).rejects.toMatchObject({ code: "STALE_REVISION" })
  expect(await readFile(file, "utf8")).toBe("changed")
})
it("rejects traversal and symlink escapes, including new outputs", async () => {
  await symlink(tmpdir(), path.join(root, "outside"))
  await expect(resolveProjectPath(root, "../escape", true)).rejects.toMatchObject({ code: "FORBIDDEN" })
  await expect(resolveProjectPath(root, "outside/new.pdf", true)).rejects.toMatchObject({ code: "FORBIDDEN" })
})
it("accepts absolute paths through the configured root alias and returns their canonical path", async () => {
  const file = path.join(root, "alias.underleaf")
  await writeFile(file, "document")
  const resolved = await resolveProjectPath(root, path.resolve(file))
  expect(resolved).toBe(await realpath(file))
})
it("bounds file reads and rejects symlinks", async () => {
  const file = path.join(root, "large")
  await writeFile(file, "123456789")
  await expect(readBoundedFile(file, 4)).rejects.toMatchObject({ code: "INVALID_INPUT" })
  await symlink(file, path.join(root, "link"))
  await expect(readBoundedFile(path.join(root, "link"))).rejects.toMatchObject({ code: "INVALID_INPUT" })
})
it("cancels lock waits without entering the protected operation", async () => {
  const file = path.join(root, "locked")
  let finish!: () => void
  const held = withFileLock(file, () => new Promise<void>(resolve => { finish = resolve }))
  while (!finish) await new Promise(resolve => setTimeout(resolve, 1))
  const controller = new AbortController()
  const blocked = withFileLock(file, async () => { throw new Error("entered") }, { signal: controller.signal })
  controller.abort()
  await expect(blocked).rejects.toMatchObject({ code: "CANCELLED" })
  finish(); await held
  await expect(withFileLock(file, async () => "available")).resolves.toBe("available")
})
