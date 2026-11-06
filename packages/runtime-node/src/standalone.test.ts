import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  STANDALONE_ROLE_ENV,
  isStandaloneBinary,
  prepareStandaloneSharp,
  registerStandaloneAssets,
  standaloneFile,
  standaloneFontDirectory,
  standaloneWorkerEnvironment,
  takeStandaloneRole,
} from "./standalone"

const directories: string[] = []
async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), "underleaf-standalone-"))
  directories.push(directory)
  return directory
}

afterEach(async () => {
  delete process.env[STANDALONE_ROLE_ENV]
  delete (globalThis as Record<symbol, unknown>)[Symbol.for("underleaf.sharp-native")]
  registerStandaloneAssets({ version: "reset", fonts: {} })
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

describe("standalone executable support", () => {
  it("is not active when running from source", () => {
    expect(isStandaloneBinary()).toBe(false)
  })

  it("passes a worker role through the environment and clears it on read", () => {
    const env = standaloneWorkerEnvironment("compiler-worker", { KEEP: "1" })
    expect(env).toEqual({ KEEP: "1", [STANDALONE_ROLE_ENV]: "compiler-worker" })
    process.env[STANDALONE_ROLE_ENV] = "pdf-worker"
    expect(takeStandaloneRole()).toBe("pdf-worker")
    expect(process.env[STANDALONE_ROLE_ENV]).toBeUndefined()
    expect(takeStandaloneRole()).toBeUndefined()
  })

  it("rejects unknown worker roles", () => {
    process.env[STANDALONE_ROLE_ENV] = "shell"
    expect(() => takeStandaloneRole()).toThrow(/Unknown Underleaf worker role/)
  })

  it("extracts embedded fonts and native files once into a versioned cache directory", async () => {
    const source = await temporaryDirectory()
    const cache = await temporaryDirectory()
    await writeFile(path.join(source, "regular.ttf"), "font")
    await writeFile(path.join(source, "addon.node"), "addon")
    registerStandaloneAssets({
      version: "1.0.0+test",
      fonts: { "catalog/inter/regular.ttf": path.join(source, "regular.ttf") },
      nativeFiles: { "@img/sharp-test/lib/addon.node": path.join(source, "addon.node") },
      sharpNative: "@img/sharp-test/lib/addon.node",
      mermaidBundle: "/embedded/mermaid.min.js",
    })

    const fonts = await standaloneFontDirectory(cache)
    expect(await readFile(path.join(fonts, "catalog/inter/regular.ttf"), "utf8")).toBe("font")
    await prepareStandaloneSharp(cache)
    const native = (globalThis as Record<symbol, unknown>)[Symbol.for("underleaf.sharp-native")]
    expect(native).toBe(path.join(path.dirname(fonts), "native", "@img", "sharp-test", "lib", "addon.node"))
    expect(await readFile(native as string, "utf8")).toBe("addon")
    expect(standaloneFile("mermaidBundle")).toBe("/embedded/mermaid.min.js")

    // A second registration of the same build reuses the completed copy.
    registerStandaloneAssets({
      version: "1.0.0+test",
      fonts: { "catalog/inter/regular.ttf": path.join(source, "missing.ttf") },
      nativeFiles: { "@img/sharp-test/lib/addon.node": path.join(source, "addon.node") },
    })
    expect(await standaloneFontDirectory(cache)).toBe(fonts)
    expect((await readdir(path.join(cache, "standalone"))).filter(name => name.startsWith("."))).toEqual([])
  })

  it("refuses embedded paths that escape the extraction directory", async () => {
    const source = await temporaryDirectory()
    await writeFile(path.join(source, "font.ttf"), "font")
    registerStandaloneAssets({ version: "escape", fonts: { "../outside.ttf": path.join(source, "font.ttf") } })
    await expect(standaloneFontDirectory(await temporaryDirectory())).rejects.toThrow(/Invalid embedded file path/)
  })
})
