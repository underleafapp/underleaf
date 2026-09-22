import { chmod, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import { replaceFilePreservingMode } from "./atomic-file.ts"

const temporaryDirectories: string[] = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe("replaceFilePreservingMode", () => {
  it.runIf(process.platform !== "win32")("keeps restrictive document permissions after atomic replacement", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "underleaf-atomic-"))
    temporaryDirectories.push(directory)
    const destination = path.join(directory, "document.underleaf")
    const source = path.join(directory, ".document.underleaf.tmp")
    await writeFile(destination, "old", { mode: 0o600 })
    await chmod(destination, 0o600)
    await writeFile(source, "new", { mode: 0o644 })

    await replaceFilePreservingMode({ stat, chmod, rename }, source, destination)

    expect(await readFile(destination, "utf8")).toBe("new")
    expect((await stat(destination)).mode & 0o777).toBe(0o600)
  })
})
