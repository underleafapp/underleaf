import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { spawn } from "node:child_process"
import { describe, expect, it, vi } from "vitest"
import { AGENT_SCOPES } from "@underleaf/contracts/auth/agent"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import { readBoundedHandle, type BoundedInputFileHandle } from "./helpers"
import { runCli } from "./runner"

interface ProcessResult {
  status: number | null
  stdout: string
  stderr: string
}

function runCliProcess(args: readonly string[], cwd: string, environment: NodeJS.ProcessEnv = {}): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    const entrypoint = path.resolve(process.cwd(), "packages/cli/src/bin.ts")
    const child = spawn("bun", [entrypoint, ...args], { cwd, env: { ...process.env, ...environment }, stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    const timeout = setTimeout(() => child.kill("SIGTERM"), 25_000)
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => { stdout += chunk })
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk })
    child.once("error", (error) => {
      clearTimeout(timeout)
      reject(error)
    })
    child.once("close", (status) => {
      clearTimeout(timeout)
      resolve({ status, stdout, stderr })
    })
  })
}

describe("Underleaf CLI subprocess integration", () => {
  it("retries blank creation across processes and renders the first operation job with empty state", async () => {
    const project = await mkdtemp(path.join(os.tmpdir(), "underleaf-cli-first-use-"))
    const environment = { UNDERLEAF_CONFIG_DIR: path.join(project, "private-state") }
    const invoke = (args: readonly string[]) => runCliProcess([...args, "--root", project, "--json"], project, environment)
    try {
      const args = ["documents", "create", "--title", "First use", "--operation-id", "first-create"]
      const invalidDestination = await invoke([...args, "--out", path.join(project, "ignored.underleaf")])
      expect(invalidDestination.status).toBe(2)
      expect(JSON.parse(invalidDestination.stdout).error.message).toContain("'--out' requires '--from'")
      const first = await invoke(args)
      const retry = await invoke(args)
      expect(first.status, first.stdout + first.stderr).toBe(0)
      expect(retry.status, retry.stdout + retry.stderr).toBe(0)
      expect(JSON.parse(retry.stdout)).toEqual(JSON.parse(first.stdout))
      const changed = await invoke(["documents", "create", "--title", "Different title", "--operation-id", "first-create"])
      expect(changed.status).toBe(4)
      expect(JSON.parse(changed.stdout).error.code).toBe("OPERATION_ID_REUSED")
      const target = `file:${JSON.parse(first.stdout).target.path}`
      const output = path.join(project, "first.md")
      const rendered = await invoke(["render", "--target", target, "--format", "markdown", "--operation-id", "first-render", "--out", output])
      expect(rendered.status, rendered.stdout + rendered.stderr).toBe(0)
      const result = JSON.parse(rendered.stdout)
      expect(result.job.status).toBe("succeeded")
      expect(await readFile(output, "utf8")).toBeDefined()
      const repeated = await invoke(["render", "--target", target, "--format", "markdown", "--operation-id", "first-render"])
      expect(repeated.status, repeated.stdout + repeated.stderr).toBe(0)
      expect(JSON.parse(repeated.stdout)).toMatchObject({ jobId: result.job.jobId, status: "succeeded" })
    } finally { await rm(project, { recursive: true, force: true }) }
  }, 30_000)

  it("exposes validated command and group help without opening a runtime", async () => {
    const createRuntime = vi.fn()
    const invoke = async (argv: readonly string[]) => {
      let stdout = ""
      const status = await runCli({ argv, createRuntime, io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false } })
      return { status, response: JSON.parse(stdout) }
    }
    const apply = await invoke(["document", "apply", "--help", "--json"])
    expect(apply.status).toBe(0)
    expect(apply.response.options).toContainEqual(expect.objectContaining({ name: "file-digest", type: "value", description: expect.stringContaining("fileDigest") }))
    expect(apply.response.options).toContainEqual(expect.objectContaining({ name: "operations", description: expect.stringContaining("JSON file") }))
    expect(apply.response.notes.join(" ")).toContain("Cloud mutations use --expect-revision and --expect-version")
    expect((await invoke(["document", "apply", "--help", "--json=true"])).response.command).toBe("document apply")
    const group = await invoke(["documents", "--help", "--json"])
    expect(group.response.commands).toContain("documents create")
    expect(group.response.commands).not.toContain("render")
    const render = await invoke(["render", "--help", "--json"])
    expect(render.response.options).toContainEqual(expect.objectContaining({ name: "out", description: expect.stringContaining("waits for completion") }))
    expect((await invoke(["document", "typo", "--help", "--json"])).status).toBe(2)
    expect((await invoke(["document", "apply", "--typo", "value", "--help", "--json"])).status).toBe(2)
    expect(createRuntime).not.toHaveBeenCalled()
  })

  it("reads a native V2 local document through the real CLI and Node runtime", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-cli-"))
    try {
      const documentPath = path.join(projectRoot, "draft.underleaf")
      await writeFile(documentPath, JSON.stringify({
        version: 2,
        schemaRevision: 2,
        id: "document-1",
        title: "CLI integration",
        content: [{ id: "paragraph-1", type: "p", children: [{ text: "Native document" }] }],
        publishing: { margin: "normal" },
        variables: [{ key: "audience", value: "test" }],
        createdAt: "2026-10-11T00:00:00.000Z",
        updatedAt: "2026-10-11T00:00:00.000Z",
      }), "utf8")

      const result = await runCliProcess([
        "document", "read", "--target", `file:${documentPath}`, "--root", projectRoot, "--json",
      ], projectRoot)

      expect(result.status).toBe(0)
      expect(result.stderr).toBe("")
      const response = JSON.parse(result.stdout) as Record<string, unknown>
      expect(response).toMatchObject({
        apiVersion: 1,
        target: { kind: "local", path: documentPath },
        documentId: "document-1",
        title: "CLI integration",
        publishing: { margin: "normal" },
        variables: [{ key: "audience", value: "test" }],
        content: [{ id: "paragraph-1", type: "p", children: [{ text: "Native document" }] }],
        offset: 0,
        total: 1,
        truncated: false,
      })
      expect(response.fileDigest).toEqual(expect.stringMatching(/^[a-f0-9]{64}$/))
    } finally {
      await rm(projectRoot, { recursive: true, force: true })
    }
  }, 30_000)

  it("imports a .bib file into a local document through the real CLI and Node runtime", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-cli-bibtex-"))
    try {
      const documentPath = path.join(projectRoot, "draft.underleaf")
      await writeFile(documentPath, JSON.stringify({
        version: 2, schemaRevision: 2, id: "document-1", title: "Bibliography",
        content: [{ id: "paragraph-1", type: "p", children: [{ text: "Body" }] }],
        publishing: {}, variables: [],
        createdAt: "2026-10-11T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z",
      }), "utf8")
      await writeFile(path.join(projectRoot, "refs.bib"), "@article{smith2020, author = {Jane Smith}, title = {A study of {M}\\\"uller}, journal = {Things}, year = 2020, address = {Paris}}", "utf8")
      const invoke = (args: readonly string[]) => runCliProcess([...args, "--root", projectRoot, "--json"], projectRoot, { UNDERLEAF_CONFIG_DIR: path.join(projectRoot, "private-state") })
      const target = `file:${documentPath}`
      const digest = (JSON.parse((await invoke(["document", "read", "--target", target])).stdout) as { fileDigest: string }).fileDigest

      const bad = await invoke(["bibliography", "import", "--target", target, "--bibtex", "refs.bib", "--on-conflict", "merge", "--file-digest", digest])
      expect(bad.status).toBe(2)
      expect(JSON.parse(bad.stdout).error.message).toContain("--on-conflict")

      const imported = await invoke(["bibliography", "import", "--target", target, "--bibtex", "refs.bib", "--file-digest", digest, "--operation-id", "bib-import-1"])
      expect(imported.status, imported.stdout + imported.stderr).toBe(0)
      expect(JSON.parse(imported.stdout)).toMatchObject({
        ok: true, applied: true,
        diagnostics: expect.arrayContaining([expect.objectContaining({ code: "bibtex-unmapped-field", message: expect.stringContaining("address") })]),
      })
      const read = JSON.parse((await invoke(["document", "read", "--target", target])).stdout) as { content: Array<Record<string, unknown>> }
      expect(read.content.at(-1)).toMatchObject({ type: "bibliography", style: "ieee", entries: [{ key: "smith2020", authors: ["Smith, Jane"], title: "A study of Müller" }] })
    } finally {
      await rm(projectRoot, { recursive: true, force: true })
    }
  }, 60_000)

  it("writes Underleaf Markdown and prints a compact read through the real CLI and Node runtime", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-cli-markdown-"))
    try {
      const documentPath = path.join(projectRoot, "draft.underleaf")
      await writeFile(documentPath, JSON.stringify({
        version: 2, schemaRevision: 2, id: "document-1", title: "Markdown",
        content: [{ id: "intro", type: "h1", children: [{ text: "Intro" }] }, { id: "tail", type: "p", children: [{ text: "Tail" }] }],
        publishing: {}, variables: [],
        createdAt: "2026-10-11T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z",
      }), "utf8")
      await writeFile(path.join(projectRoot, "section.md"), "## Method {#sec-method}\n\nWe cite [@smith2020, p. 4] and see @sec-method.\n\n$$\nE = mc^2\n$$ {#eq-energy}\n", "utf8")
      const invoke = (args: readonly string[], json = true) => runCliProcess([...args, "--root", projectRoot, ...(json ? ["--json"] : [])], projectRoot, { UNDERLEAF_CONFIG_DIR: path.join(projectRoot, "private-state") })
      const target = `file:${documentPath}`
      const digest = (JSON.parse((await invoke(["document", "read", "--target", target])).stdout) as { fileDigest: string }).fileDigest

      const conflicting = await invoke(["document", "write", "--target", target, "--markdown", "section.md", "--after", "intro", "--replace", "tail", "--file-digest", digest])
      expect(conflicting.status).toBe(2)
      expect(JSON.parse(conflicting.stdout).error.message).toContain("at most one")

      const written = await invoke(["document", "write", "--target", target, "--markdown", "section.md", "--after", "intro", "--file-digest", digest, "--operation-id", "write-1"])
      expect(written.status, written.stdout + written.stderr).toBe(0)
      expect(JSON.parse(written.stdout)).toMatchObject({ ok: true, applied: true, changes: { inserted: expect.arrayContaining(["sec-method", "eq-energy"]) } })

      const compact = await invoke(["document", "read", "--target", target, "--format", "compact"], false)
      expect(compact.status, compact.stdout + compact.stderr).toBe(0)
      expect(compact.stdout).toContain('"fileDigest"')
      expect(compact.stdout).toContain("# Intro {#intro}")
      expect(compact.stdout).toContain("## Method {#sec-method}")
      expect(compact.stdout).toContain("[@smith2020, p. 4]")
      expect(compact.stdout).toContain("$$ {#eq-energy}")
      expect((await invoke(["document", "read", "--target", target, "--format", "xml"])).status).toBe(2)
    } finally {
      await rm(projectRoot, { recursive: true, force: true })
    }
  }, 90_000)

  it("checks a local document without writing, and a write returns the same diagnostics", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-cli-check-"))
    try {
      const documentPath = path.join(projectRoot, "draft.underleaf")
      const content = [
        { id: "intro", type: "p", children: [{ text: "See " }, { type: "ref", target: "missing", children: [{ text: "" }] }] },
        { id: "bad-eq", type: "equation", texExpression: "\\foobar{x} + 1", children: [{ text: "" }] },
        { id: "note", type: "callout", children: [{ id: "note-p", type: "p", children: [{ text: "Aside" }] }] },
      ]
      await writeFile(documentPath, JSON.stringify({
        version: 2, schemaRevision: 2, id: "document-1", title: "Check", content, publishing: {}, variables: [],
        createdAt: "2026-10-11T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z",
      }), "utf8")
      const invoke = (args: readonly string[]) => runCliProcess([...args, "--root", projectRoot, "--json"], projectRoot, { UNDERLEAF_CONFIG_DIR: path.join(projectRoot, "private-state") })
      const target = `file:${documentPath}`
      const before = await readFile(documentPath, "utf8")

      const checked = await invoke(["check", "--target", target])
      expect(checked.status, checked.stdout + checked.stderr).toBe(0)
      const report = JSON.parse(checked.stdout) as { diagnostics: Array<{ code: string; path?: string[] }>; revision: string }
      expect(report.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.path])).toEqual([
        ["reference-unresolved", ["intro"]],
        ["equation-unconvertible", ["bad-eq"]],
        ["academic-avoid", ["note"]],
      ])
      expect(await readFile(documentPath, "utf8")).toBe(before)

      const digest = (JSON.parse((await invoke(["document", "read", "--target", target])).stdout) as { fileDigest: string }).fileDigest
      await writeFile(path.join(projectRoot, "operations.json"), JSON.stringify([{ name: "setTitle", args: { title: "Renamed" } }]), "utf8")
      const written = await invoke(["document", "apply", "--target", target, "--operations", "operations.json", "--file-digest", digest, "--operation-id", "check-parity-1"])
      expect(written.status, written.stdout + written.stderr).toBe(0)
      expect(JSON.parse(written.stdout).diagnostics).toEqual(report.diagnostics)
    } finally {
      await rm(projectRoot, { recursive: true, force: true })
    }
  }, 60_000)

  it("starts a durable import job through the shared CLI runtime port", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-cli-import-"))
    const sourcePath = path.join(projectRoot, "source.md")
    await writeFile(sourcePath, "# Import me", "utf8")
    const startImport = vi.fn(async (request: unknown) => ({ request, jobId: "import-job-1", status: "queued" }))
    const runtime = {
      actor: { source: "internal" },
      imports: { start: startImport },
    } as unknown as UnderleafAgentRuntime
    let stdout = ""

    try {
      const status = await runCli({
        argv: ["import", "start", "--source", sourcePath, "--create-path", "imported.underleaf", "--root", projectRoot, "--json"],
        runtime,
        io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
      })

      expect(status).toBe(0)
      expect(startImport).toHaveBeenCalledTimes(1)
      expect(startImport.mock.calls[0]?.[0]).toMatchObject({
        source: { fileName: "source.md", mimeType: "text/markdown" },
        destination: { kind: "local", path: "imported.underleaf" },
      })
      const request = startImport.mock.calls[0]?.[0] as { source: { bytes: Uint8Array } }
      expect(new TextDecoder().decode(request.source.bytes)).toBe("# Import me")
      expect(JSON.parse(stdout)).toMatchObject({ jobId: "import-job-1", status: "queued" })
    } finally {
      await rm(projectRoot, { recursive: true, force: true })
    }
  })

  it("classifies malformed native operation envelopes as actionable input errors", async () => {
    const project = await mkdtemp(path.join(os.tmpdir(), "underleaf-cli-invalid-"))
    try {
      const operations = path.join(project, "operations.json")
      await writeFile(operations, JSON.stringify([{ op: "insertNodes" }]))
      const apply = vi.fn()
      const runtime = { actor: { source: "cli" }, operations: { apply } } as unknown as UnderleafAgentRuntime
      let stdout = ""
      const status = await runCli({ argv: ["document", "apply", "--target", `file:${path.join(project, "draft.underleaf")}`, "--operations", operations, "--file-digest", "a".repeat(64), "--json"], runtime, io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false } })
      expect(status).toBe(2)
      expect(JSON.parse(stdout)).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", retryable: false, message: expect.stringContaining("operations.0.name"), details: { issues: expect.arrayContaining([expect.objectContaining({ path: "operations.0.args" })]) } } })
      expect(apply).not.toHaveBeenCalled()
    } finally { await rm(project, { recursive: true, force: true }) }
  })

  it("reads the whole bounded input across multiple short file reads", async () => {
    const source = new TextEncoder().encode("short reads must not truncate")
    let position = 0
    const handle = {
      stat: async () => ({ size: source.byteLength }),
      read: async (buffer: Buffer, offset: number, length: number, filePosition: number) => {
        expect(filePosition).toBe(position)
        const count = Math.min(3, length, source.byteLength - position)
        if (count > 0) buffer.set(source.subarray(position, position + count), offset)
        position += count
        return { bytesRead: count, buffer }
      },
    }
    const bytes = await readBoundedHandle(handle as unknown as BoundedInputFileHandle, 64)
    expect(new TextDecoder().decode(bytes)).toBe("short reads must not truncate")
    expect(position).toBe(source.byteLength)
  })

  it("prints structured operation failures while returning their semantic exit status", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-cli-failure-"))
    const operationsPath = path.join(projectRoot, "operations.json")
    await writeFile(operationsPath, JSON.stringify([{ name: "setTitle", args: { title: "Updated" } }]), "utf8")
    const result = {
      apiVersion: 1,
      ok: false,
      operationId: "operation-1",
      error: { code: "STALE_REVISION", message: "Read the document again.", retryable: false },
    }
    const runtime = {
      actor: { source: "internal" },
      operations: { apply: vi.fn(async () => result) },
    } as unknown as UnderleafAgentRuntime
    let stdout = ""

    try {
      const status = await runCli({
        argv: [
          "document", "apply", "--target", "file:/project/draft.underleaf",
          "--file-digest", `sha256:${"a".repeat(64)}`,
          "--operations", operationsPath, "--operation-id", "operation-1", "--json",
        ],
        runtime,
        io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
      })

      expect(status).toBe(4)
      expect(JSON.parse(stdout)).toMatchObject({ ok: false, error: { code: "STALE_REVISION" } })
    } finally {
      await rm(projectRoot, { recursive: true, force: true })
    }
  })

  it("returns a nonzero status when a durable job has failed", async () => {
    const runtime = {
      actor: { source: "internal" },
      jobs: { status: vi.fn(async () => ({ jobId: "job-1", status: "failed", diagnostics: [], artifacts: [], createdAt: "2026-10-11T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z", canCancel: false })) },
    } as unknown as UnderleafAgentRuntime
    let stdout = ""

    const status = await runCli({
      argv: ["jobs", "status", "--job-id", "job-1", "--json"],
      runtime,
      io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
    })

    expect(status).toBe(6)
    expect(JSON.parse(stdout)).toMatchObject({ jobId: "job-1", status: "failed" })
  })

  it("passes an explicit render operation ID through the runtime port", async () => {
    const start = vi.fn(async (request: unknown) => ({ jobId: "render-job-1", status: "queued", request }))
    const runtime = {
      actor: { source: "internal" },
      render: { start },
    } as unknown as UnderleafAgentRuntime
    let stdout = ""

    const status = await runCli({
      argv: ["render", "--target", "file:/project/draft.underleaf", "--operation-id", "render-operation-1", "--json"],
      runtime,
      io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
    })

    expect(status).toBe(0)
    expect(start.mock.calls[0]?.[0]).toMatchObject({ operationId: "render-operation-1", format: "pdf" })
    expect(JSON.parse(stdout)).toMatchObject({ jobId: "render-job-1", status: "queued" })
  })

  it("applies a publishing preset through the shared revision-checked operation service", async () => {
    const apply = vi.fn(async (envelope: unknown) => ({ apiVersion: 1, ok: true, operationId: (envelope as { operationId: string }).operationId }))
    const runtime = { actor: { source: "internal" }, operations: { apply } } as unknown as UnderleafAgentRuntime
    let stdout = ""
    const fileDigest = "a".repeat(64)

    const status = await runCli({
      argv: ["presets", "apply", "--target", "file:/project/draft.underleaf", "--preset", "wide", "--file-digest", fileDigest, "--operation-id", "preset-operation-1", "--json"],
      runtime,
      io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
    })

    expect(status).toBe(0)
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({
      operationId: "preset-operation-1",
      target: { kind: "local", path: "/project/draft.underleaf" },
      expectedRevision: { fileDigest },
      operations: [{ name: "setPublishing", args: { publishing: { margin: "wide" } } }],
    }), { source: "cli" }, undefined)
    expect(JSON.parse(stdout)).toMatchObject({ ok: true, operationId: "preset-operation-1" })
  })

  it("reads account overview from the explicitly selected profile", async () => {
    const overview = vi.fn(async ({ profile }: { profile: string }) => ({ profile, user: { id: "user-1", email: "p@example.test", name: null, plan: "free" } }))
    const runtime = { actor: { source: "internal" }, account: { overview } } as unknown as UnderleafAgentRuntime
    let stdout = ""

    const status = await runCli({
      argv: ["account", "overview", "--profile", "personal", "--json"],
      runtime,
      io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
    })

    expect(status).toBe(0)
    expect(overview).toHaveBeenCalledWith({ profile: "personal" }, undefined)
    expect(JSON.parse(stdout)).toMatchObject({ profile: "personal", user: { plan: "free" } })
  })

  it("writes asset output relative to the configured project and rejects paths outside it", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-cli-asset-output-"))
    const canonicalProjectRoot = await realpath(projectRoot)
    const read = vi.fn(async () => ({ asset: { assetId: "asset-1" }, bytes: new Uint8Array([1, 2, 3]) }))
    const runtime = { actor: { source: "internal" }, assets: { read } } as unknown as UnderleafAgentRuntime
    let stdout = ""
    let stderr = ""
    try {
      const status = await runCli({
        argv: ["assets", "read", "--root", projectRoot, "--target", "file:draft.underleaf", "--asset-id", "asset-1", "--out", "asset.bin", "--json"],
        runtime,
        io: { writeStdout: (text) => { stdout += text }, writeStderr: (text) => { stderr += text }, isTTY: false },
      })
      expect(status).toBe(0)
      expect(read).toHaveBeenCalledWith({ target: { kind: "local", path: path.join(projectRoot, "draft.underleaf") }, assetId: "asset-1" }, undefined)
      expect(await readFile(path.join(projectRoot, "asset.bin"))).toEqual(Buffer.from([1, 2, 3]))
      expect(JSON.parse(stdout)).toMatchObject({ path: path.join(canonicalProjectRoot, "asset.bin"), byteLength: 3 })
      expect(stderr).toBe("")

      stdout = ""
      const outside = await runCli({
        argv: ["assets", "read", "--root", projectRoot, "--target", "file:draft.underleaf", "--asset-id", "asset-1", "--out", path.join(os.tmpdir(), "underleaf-outside-root.bin"), "--json"],
        runtime,
        io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
      })
      expect(outside).toBe(3)
      expect(read).toHaveBeenCalledTimes(1)
      expect(JSON.parse(stdout)).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } })
    } finally { await rm(projectRoot, { recursive: true, force: true }) }
  })

  it("resolves sync local targets relative to the configured project root", async () => {
    const projectRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-cli-sync-root-"))
    const statusSync = vi.fn(async (request: unknown) => request)
    const runtime = { actor: { source: "internal" }, sync: { status: statusSync } } as unknown as UnderleafAgentRuntime
    let stdout = ""
    try {
      const status = await runCli({
        argv: ["sync", "status", "--root", projectRoot, "--local-target", "file:draft.underleaf", "--json"],
        runtime,
        io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
      })
      expect(status).toBe(0)
      expect(statusSync).toHaveBeenCalledWith({ localTarget: { kind: "local", path: path.join(projectRoot, "draft.underleaf") } }, undefined)
      expect(JSON.parse(stdout)).toMatchObject({ localTarget: { path: path.join(projectRoot, "draft.underleaf") } })
    } finally { await rm(projectRoot, { recursive: true, force: true }) }
  })

  it("validates a render timeout before starting a durable job", async () => {
    const start = vi.fn(async () => ({ jobId: "render-job-1", status: "queued" }))
    const runtime = { actor: { source: "internal" }, render: { start } } as unknown as UnderleafAgentRuntime
    let stderr = ""
    const status = await runCli({
      argv: ["render", "--target", "file:/project/draft.underleaf", "--timeout-ms", "not-a-number"],
      runtime,
      io: { writeStdout: () => undefined, writeStderr: (text) => { stderr += text }, isTTY: false },
    })
    expect(status).toBe(2)
    expect(stderr).toContain("--timeout-ms")
    expect(start).not.toHaveBeenCalled()
  })

  it("returns the cancellation exit status for a cancelled durable job", async () => {
    const statusJob = vi.fn(async () => ({ jobId: "job-1", status: "cancelled", diagnostics: [], artifacts: [], createdAt: "2026-10-11T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z", canCancel: false }))
    const runtime = { actor: { source: "internal" }, jobs: { status: statusJob } } as unknown as UnderleafAgentRuntime
    let stdout = ""
    const status = await runCli({
      argv: ["jobs", "status", "--job-id", "job-1", "--json"],
      runtime,
      io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
    })
    expect(status).toBe(8)
    expect(JSON.parse(stdout)).toMatchObject({ status: "cancelled" })
  })

  it("no longer accepts the removed AI commands", async () => {
    for (const argv of [["ai", "run"], ["ai", "apply"], ["sessions", "list"]]) {
      let stderr = ""
      const status = await runCli({
        argv: [...argv, "--json"],
        runtime: { actor: { source: "internal" } } as unknown as UnderleafAgentRuntime,
        io: { writeStdout: () => undefined, writeStderr: (text) => { stderr += text }, isTTY: false },
      })
      expect(status, argv.join(" ")).toBe(2)
      expect(stderr + "").not.toContain("session")
    }
  })

  it("rejects cloud revision preconditions when creating a new sync target", async () => {
    const push = vi.fn()
    const runtime = { actor: { source: "internal" }, sync: { push } } as unknown as UnderleafAgentRuntime
    let stdout = ""
    const status = await runCli({
      argv: ["sync", "push", "--local-target", "file:/project/draft.underleaf", "--create", "--profile", "personal", "--expect-revision", "sha256:revision", "--expect-version", "1", "--json"],
      runtime,
      io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
    })
    expect(status).toBe(2)
    expect(push).not.toHaveBeenCalled()
    expect(JSON.parse(stdout)).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", message: expect.stringContaining("newly created cloud target") } })
  })

  it("passes the cancellation signal through to MCP serve", async () => {
    const received: { signal?: AbortSignal }[] = []
    const runMcpServer = vi.fn(async (options: { signal?: AbortSignal }) => { received.push(options) })
    vi.doMock("@underleaf/mcp-server/server", () => ({ runMcpServer }))
    const signal = AbortSignal.abort()
    try {
      const status = await runCli({
        argv: ["mcp", "serve", "--root", "/tmp"],
        signal,
        io: { writeStdout: () => undefined, writeStderr: () => undefined, isTTY: false },
      })
      expect(status).toBe(0)
      expect(received[0]?.signal).toBe(signal)
    } finally {
      vi.doUnmock("@underleaf/mcp-server/server")
    }
  })

  it("treats help as an option only before the end-of-options marker", async () => {
    let stdout = ""
    let stderr = ""
    const valueHelp = await runCli({
      argv: ["documents", "create", "--title", "--help"],
      io: { writeStdout: (text) => { stdout += text }, writeStderr: (text) => { stderr += text }, isTTY: false },
    })
    expect(valueHelp).toBe(2)
    expect(stdout).toBe("")
    expect(stderr).toContain("Option '--title' needs a value.")

    stdout = ""
    stderr = ""
    const afterTerminator = await runCli({
      argv: ["documents", "--", "--help"],
      io: { writeStdout: (text) => { stdout += text }, writeStderr: (text) => { stderr += text }, isTTY: false },
    })
    expect(afterTerminator).toBe(2)
    expect(stdout).toBe("")
    expect(stderr).toContain("Unknown command")

    stdout = ""
    const jsonError = await runCli({
      argv: ["unknown", "--json=true"],
      io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
    })
    expect(jsonError).toBe(2)
    expect(JSON.parse(stdout)).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } })
  })

  it("sends the observed local digest when resolving in favor of the cloud copy", async () => {
    const resolve = vi.fn(async () => ({ state: "clean", localTarget: { kind: "local", path: "/project/draft.underleaf" } }))
    const runtime = { actor: { source: "internal" }, sync: { resolve } } as unknown as UnderleafAgentRuntime
    const digest = "b".repeat(64)
    let stdout = ""

    const status = await runCli({
      argv: ["sync", "resolve", "--local-target", "file:/project/draft.underleaf", "--cloud-target", "cloud:personal/draft-1", "--resolution", "keep-cloud", "--expected-local-digest", digest, "--operation-id", "resolve-1", "--json"],
      runtime,
      io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
    })

    expect(status).toBe(0)
    expect(resolve).toHaveBeenCalledWith({
      localTarget: { kind: "local", path: "/project/draft.underleaf" },
      cloudTarget: { kind: "cloud", profile: "personal", documentId: "draft-1" },
      resolution: "keep-cloud",
      expectedLocalDigest: digest,
      operationId: "resolve-1",
    }, undefined)
    expect(JSON.parse(stdout)).toMatchObject({ state: "clean" })
  })

  it("starts the documented auth login command with an existing profile origin or production default", async () => {
    const beginLogin = vi.fn(async () => ({
      loginId: "login-1",
      profile: "default",
      userCode: "ABCD-EFGH",
      verificationUri: "https://underleaf.xyz/auth/device",
      verificationUriComplete: "https://underleaf.xyz/auth/device?code=ABCD-EFGH",
      expiresIn: 600,
      interval: 5,
    }))
    const runtime = {
      actor: { source: "internal" },
      auth: { beginLogin, listProfiles: vi.fn(async () => []) },
    } as unknown as UnderleafAgentRuntime
    let stdout = ""

    await runCli({
      argv: ["auth", "login", "--json"],
      runtime,
      io: { writeStdout: (text) => { stdout += text }, writeStderr: () => undefined, isTTY: false },
    })

    expect(beginLogin).toHaveBeenCalledWith(expect.objectContaining({
      profile: { name: "default", apiUrl: "https://underleaf.xyz" },
      scopes: AGENT_SCOPES,
    }), undefined)
    expect(JSON.parse(stdout)).toMatchObject({ pending: true, profile: "default" })
  })
})
