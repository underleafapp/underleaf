import { createHash } from "node:crypto"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { gzipSync } from "node:zlib"
import { afterEach, describe, expect, it, vi } from "vitest"
import { parseArguments } from "../arguments"
import { runSetup, type SetupDependencies } from "../commands/setup"
import { runUpdate } from "../commands/update"
import { compareVersions, type BuildInfo } from "./build-info"
import { downloadExecutable, extractExecutable, type Fetch } from "./registry"
import { updateNotice } from "./update-notice"

const directories: string[] = []
afterEach(async () => { await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true }))) })
async function temporaryDirectory() {
  const directory = await mkdtemp(path.join(tmpdir(), "underleaf-distribution-"))
  directories.push(directory)
  return directory
}

/** A minimal ustar archive, as `npm pack` writes it. */
function tarball(entries: Record<string, Uint8Array>): Uint8Array {
  const blocks: Buffer[] = []
  for (const [name, body] of Object.entries(entries)) {
    const header = Buffer.alloc(512)
    header.write(name, 0, 100)
    header.write("0000755\0", 100)
    header.write(`${body.byteLength.toString(8).padStart(11, "0")}\0`, 124)
    header.write("0", 156)
    header.write("ustar\0", 257)
    blocks.push(header, Buffer.from(body), Buffer.alloc((512 - (body.byteLength % 512)) % 512))
  }
  blocks.push(Buffer.alloc(1024))
  return Buffer.concat(blocks)
}

function fakeRegistry(packages: Record<string, { version: string; tgz: Uint8Array; integrity?: string }>, latest: string): Fetch {
  return vi.fn(async (url: string) => {
    if (url === "https://registry.test/underleaf/latest") return Response.json({ version: latest })
    for (const [name, entry] of Object.entries(packages)) {
      if (url === `https://registry.test/${name}/${entry.version}`) {
        const integrity = entry.integrity ?? `sha512-${createHash("sha512").update(entry.tgz).digest("base64")}`
        return Response.json({ dist: { tarball: `https://registry.test/${name}/-/${name}-${entry.version}.tgz`, integrity } })
      }
      if (url === `https://registry.test/${name}/-/${name}-${entry.version}.tgz`) return new Response(Buffer.from(entry.tgz))
    }
    return new Response("not found", { status: 404 })
  }) as Fetch
}

const env = { UNDERLEAF_NPM_REGISTRY: "https://registry.test/" }
const standalone: BuildInfo = { version: "1.0.0", npmPackage: "underleaf-linux-x64", installMethod: "standalone" }

describe("version comparison", () => {
  it("orders numeric parts and sorts a prerelease before its release", () => {
    expect(compareVersions("1.2.10", "1.2.9")).toBe(1)
    expect(compareVersions("1.2.0", "1.2")).toBe(0)
    expect(compareVersions("2.0.0-beta.1", "2.0.0")).toBe(-1)
    expect(compareVersions("2.0.0", "2.0.0-beta.1")).toBe(1)
    expect(compareVersions("0.9.0", "1.0.0")).toBe(-1)
  })
})

describe("registry downloads", () => {
  it("extracts only the Underleaf executable from an npm tarball", () => {
    const executable = new TextEncoder().encode("#!/bin/sh\necho hi\n")
    const tar = tarball({ "package/package.json": new TextEncoder().encode("{}"), "package/bin/underleaf": executable })
    expect(Buffer.from(extractExecutable(tar)).toString()).toBe("#!/bin/sh\necho hi\n")
    expect(() => extractExecutable(tarball({ "package/README.md": new Uint8Array(3) }))).toThrow(/does not contain/)
  })

  it("rejects a download that does not match the registry checksum", async () => {
    const tgz = gzipSync(tarball({ "package/bin/underleaf": new Uint8Array([1, 2, 3]) }))
    const bytes = await downloadExecutable("underleaf-linux-x64", "1.1.0", { env, fetch: fakeRegistry({ "underleaf-linux-x64": { version: "1.1.0", tgz } }, "1.1.0") })
    expect([...bytes]).toEqual([1, 2, 3])
    await expect(downloadExecutable("underleaf-linux-x64", "1.1.0", { env, fetch: fakeRegistry({ "underleaf-linux-x64": { version: "1.1.0", tgz, integrity: "sha512-AAAA" } }, "1.1.0") }))
      .rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE", message: expect.stringMatching(/checksum/) })
  })
})

describe("underleaf update", () => {
  it("reports status without changing anything for --check or when current", async () => {
    const fetch = fakeRegistry({}, "1.0.0")
    await expect(runUpdate(parseArguments(["update"]), { info: standalone, env, fetch }))
      .resolves.toEqual({ version: "1.0.0", latest: "1.0.0", updateAvailable: false, installMethod: "standalone" })
    await expect(runUpdate(parseArguments(["update", "--check"]), { info: standalone, env, fetch: fakeRegistry({}, "1.2.0") }))
      .resolves.toMatchObject({ latest: "1.2.0", updateAvailable: true })
  })

  it("replaces a standalone executable after verifying the new one, then refreshes skills", async () => {
    if (process.platform === "win32") return
    const directory = await temporaryDirectory()
    const target = path.join(directory, "underleaf")
    await writeFile(target, "old", { mode: 0o755 })
    const tgz = gzipSync(tarball({ "package/bin/underleaf": new TextEncoder().encode("new") }))
    const runInstalled = vi.fn(async (_file: string, args: readonly string[]) => args[0] === "version" ? JSON.stringify({ version: "1.1.0" }) : JSON.stringify({ skillsOnly: true, agents: [] }))

    const result = await runUpdate(parseArguments(["update"]), { info: standalone, env, executable: target, runInstalled, fetch: fakeRegistry({ "underleaf-linux-x64": { version: "1.1.0", tgz } }, "1.1.0") })
    expect(result).toMatchObject({ updated: true, from: "1.0.0", to: "1.1.0", skills: { skillsOnly: true } })
    expect(await readFile(target, "utf8")).toBe("new")
    expect(runInstalled).toHaveBeenLastCalledWith(target, ["setup", "--skills-only", "--json"])
  })

  it("keeps the old executable when the download reports the wrong version", async () => {
    if (process.platform === "win32") return
    const directory = await temporaryDirectory()
    const target = path.join(directory, "underleaf")
    await writeFile(target, "old", { mode: 0o755 })
    const tgz = gzipSync(tarball({ "package/bin/underleaf": new TextEncoder().encode("new") }))
    await expect(runUpdate(parseArguments(["update"]), {
      info: standalone, env, executable: target,
      runInstalled: async () => JSON.stringify({ version: "0.1.0" }),
      fetch: fakeRegistry({ "underleaf-linux-x64": { version: "1.1.0", tgz } }, "1.1.0"),
    })).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" })
    expect(await readFile(target, "utf8")).toBe("old")
  })

  it("updates npm installs through npm and refuses source checkouts", async () => {
    const npmInstall = vi.fn(async () => undefined)
    await expect(runUpdate(parseArguments(["update"]), { info: { version: "1.0.0", installMethod: "npm" }, env, npmInstall, runInstalled: async () => "{}", fetch: fakeRegistry({}, "1.1.0") }))
      .resolves.toMatchObject({ updated: true, to: "1.1.0" })
    expect(npmInstall).toHaveBeenCalledWith("1.1.0")
    await expect(runUpdate(parseArguments(["update"]), { info: { version: "0.0.0-dev", installMethod: "source" }, env, fetch: fakeRegistry({}, "1.1.0") }))
      .rejects.toMatchObject({ code: "INVALID_INPUT" })
  })
})

describe("update notice", () => {
  it("checks at most once a day and stays quiet offline", async () => {
    const cacheDirectory = await temporaryDirectory()
    const fetch = fakeRegistry({}, "1.3.0")
    const options = { info: standalone, cacheDirectory, env, fetch, now: 1_000_000 }
    await expect(updateNotice(options)).resolves.toMatch(/1\.3\.0 is available \(you have 1\.0\.0\)/)
    await expect(updateNotice({ ...options, now: 1_000_000 + 60_000 })).resolves.toMatch(/1\.3\.0/)
    expect(fetch).toHaveBeenCalledTimes(1)

    const offline = await temporaryDirectory()
    await expect(updateNotice({ ...options, cacheDirectory: offline, fetch: async () => { throw new Error("offline") } })).resolves.toBeUndefined()
    await expect(updateNotice({ ...options, env: { ...env, UNDERLEAF_NO_UPDATE_CHECK: "1" } })).resolves.toBeUndefined()
    await expect(updateNotice({ ...options, info: { version: "0.0.0-dev", installMethod: "source" } })).resolves.toBeUndefined()
  })
})

describe("underleaf setup", () => {
  function dependencies(onPath: string[], installed: string[] = []): SetupDependencies & { installs: string[] } {
    const installs: string[] = []
    return {
      installs,
      onPath: async command => onPath.includes(command),
      connect: vi.fn(async agent => {
        if (agent === "codex") throw new Error("codex failed")
        return { configured: true, skillPath: "/home/me/.claude/skills/underleaf" }
      }),
      skills: agent => ({
        install: async () => { installs.push(agent); return `/skills/${agent}` },
        remove: async () => undefined,
        installed: async () => installed.includes(agent),
      }),
    }
  }

  it("connects agents on PATH and reports per-agent failures without stopping", async () => {
    const deps = dependencies(["claude", "codex"])
    const result = await runSetup(parseArguments(["setup", "--root", "/work"]), deps)
    expect(result).toMatchObject({
      rootPath: "/work",
      agents: [
        { agent: "claude", found: true, configured: true, skillPath: "/home/me/.claude/skills/underleaf" },
        { agent: "codex", found: true, configured: false, error: "codex failed" },
      ],
      next: "Restart Claude Code to load the Underleaf tools.",
    })
    expect(deps.connect).toHaveBeenCalledWith("claude", expect.objectContaining({ command: ["connect", "claude"] }))
  })

  it("passes the core tool set through to each agent and rejects unknown sets", async () => {
    const deps = dependencies(["claude"])
    await expect(runSetup(parseArguments(["setup", "--tools", "core"]), deps)).resolves.toMatchObject({ tools: "core" })
    expect((deps.connect as ReturnType<typeof vi.fn>).mock.calls[0]?.[1].flags.get("tools")).toBe("core")
    await expect(runSetup(parseArguments(["setup", "--tools", "tiny"]), deps)).rejects.toThrow(/all or core/)
  })

  it("explains what to do when no agent is installed", async () => {
    const result = await runSetup(parseArguments(["setup"]), dependencies([]))
    expect(result.next).toMatch(/No supported agent/)
  })

  it("only rewrites skills that are already installed with --skills-only", async () => {
    const deps = dependencies(["claude", "codex"], ["codex"])
    const result = await runSetup(parseArguments(["setup", "--skills-only"]), deps)
    expect(result).toEqual({ skillsOnly: true, agents: [{ agent: "codex", product: "Codex", skillPath: "/skills/codex", skillUpdated: true }] })
    expect(deps.connect).not.toHaveBeenCalled()
  })
})
