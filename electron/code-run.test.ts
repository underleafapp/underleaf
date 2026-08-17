import { describe, it, expect, vi, afterEach } from "vitest"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createCodeRunManager, type CodeRunRequest, type RunChildPort, type SpawnFn } from "./code-run.ts"

interface FakeChild extends RunChildPort {
  stdout: { on: ReturnType<typeof vi.fn>; emit: (chunk: Buffer) => void }
  stderr: { on: ReturnType<typeof vi.fn>; emit: (chunk: Buffer) => void }
  on: ReturnType<typeof vi.fn>
  kill: ReturnType<typeof vi.fn>
  emitExit: (code: number | null) => void
  emitError: (err: Error) => void
}

type TestRequest = Omit<CodeRunRequest, "onOutput" | "onResult"> & {
  onOutput: ReturnType<typeof vi.fn>
  onResult: ReturnType<typeof vi.fn>
}

function makeChild(): FakeChild {
  let exitHandler: ((code: number | null, signal: string | null) => void) | null = null
  let errorHandler: ((err: Error) => void) | null = null
  const stdoutHandlers: Array<(chunk: Buffer) => void> = []
  const stderrHandlers: Array<(chunk: Buffer) => void> = []
  const on = vi.fn((event: string, cb: unknown) => {
    if (event === "exit") exitHandler = cb as (code: number | null, signal: string | null) => void
    if (event === "error") errorHandler = cb as (err: Error) => void
  })
  return {
    stdout: {
      on: vi.fn((_event: string, cb: (chunk: Buffer) => void) => {
        stdoutHandlers.push(cb)
      }),
      emit: (chunk: Buffer) => stdoutHandlers.forEach((cb) => cb(chunk)),
    },
    stderr: {
      on: vi.fn((_event: string, cb: (chunk: Buffer) => void) => {
        stderrHandlers.push(cb)
      }),
      emit: (chunk: Buffer) => stderrHandlers.forEach((cb) => cb(chunk)),
    },
    on,
    kill: vi.fn(),
    emitExit: (code) => exitHandler?.(code, null),
    emitError: (err) => errorHandler?.(err),
  }
}

function makeRequest(overrides: Partial<TestRequest> = {}): TestRequest {
  return {
    runId: "run-1",
    cwd: mkdtempSync(path.join(tmpdir(), "code-run-")),
    command: "python3 blk.py",
    shell: "/bin/zsh",
    timeoutMs: 60_000,
    onOutput: vi.fn(),
    onResult: vi.fn(),
    ...overrides,
  }
}

function makeManager(spawnImpl?: SpawnFn) {
  const child = makeChild()
  const spawn = spawnImpl ?? vi.fn(() => child)
  const manager = createCodeRunManager(spawn as SpawnFn)
  return { manager, child, spawn }
}

const tempDirs: string[] = []
afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("createCodeRunManager", () => {
  it("spawns the shell with -c and streams stdout/stderr", async () => {
    const { manager, child, spawn } = makeManager()
    const request = makeRequest()
    tempDirs.push(request.cwd)
    manager.start(request)
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
    expect(spawn).toHaveBeenCalledWith("/bin/zsh", ["-c", "python3 blk.py"], { cwd: request.cwd })
    child.stdout.emit(Buffer.from("hello "))
    child.stderr.emit(Buffer.from("oops"))
    child.stdout.emit(Buffer.from("world\n"))
    expect(request.onOutput).toHaveBeenNthCalledWith(1, "hello ")
    expect(request.onOutput).toHaveBeenNthCalledWith(2, "oops")
    expect(request.onOutput).toHaveBeenNthCalledWith(3, "world\n")
  })

  it("reports the exit code, captured output and duration on exit", async () => {
    const { manager, child, spawn } = makeManager()
    const request = makeRequest()
    tempDirs.push(request.cwd)
    manager.start(request)
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
    child.stdout.emit(Buffer.from("result\n"))
    child.emitExit(0)
    await vi.waitFor(() => expect(request.onResult).toHaveBeenCalled())
    const result = request.onResult.mock.calls[0][0]
    expect(result).toMatchObject({ exitCode: 0, timedOut: false, stdout: "result\n", stderr: "" })
    expect(result.durationMs).toBeGreaterThanOrEqual(0)
    expect(manager.isRunning()).toBe(false)
  })

  it("kills the child on timeout and flags the result as timed out", async () => {
    const { manager, child } = makeManager()
    const request = makeRequest({ timeoutMs: 20 })
    tempDirs.push(request.cwd)
    manager.start(request)
    await vi.waitFor(() => expect(child.kill).toHaveBeenCalledWith("SIGKILL"))
    child.emitExit(null)
    await vi.waitFor(() => expect(request.onResult).toHaveBeenCalled())
    expect(request.onResult.mock.calls[0][0]).toMatchObject({ exitCode: null, timedOut: true })
  })

  it("kill() kills the active child", async () => {
    const { manager, child, spawn } = makeManager()
    const request = makeRequest()
    tempDirs.push(request.cwd)
    manager.start(request)
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
    manager.kill()
    expect(child.kill).toHaveBeenCalled()
  })

  it("kill() throws when nothing is running", () => {
    const { manager } = makeManager()
    expect(() => manager.kill()).toThrow("No code run in progress")
  })

  it("start() throws when a run is already in progress", () => {
    const { manager } = makeManager()
    const request = makeRequest()
    tempDirs.push(request.cwd)
    manager.start(request)
    const second = makeRequest()
    tempDirs.push(second.cwd)
    expect(() => manager.start(second)).toThrow("A code run is already in progress")
  })

  it("collects newly created image files as artifacts", async () => {
    const { manager, child, spawn } = makeManager()
    const request = makeRequest()
    tempDirs.push(request.cwd)
    writeFileSync(path.join(request.cwd, "old.txt"), "x")
    manager.start(request)
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
    writeFileSync(path.join(request.cwd, "figure.png"), Buffer.from("png-bytes"))
    writeFileSync(path.join(request.cwd, "notes.md"), "md")
    child.emitExit(0)
    await vi.waitFor(() => expect(request.onResult).toHaveBeenCalled())
    const result = request.onResult.mock.calls[0][0]
    expect(result.artifacts).toEqual([
      { name: "figure.png", dataUrl: `data:image/png;base64,${Buffer.from("png-bytes").toString("base64")}` },
    ])
  })

  it("ignores pre-existing files when collecting artifacts", async () => {
    const { manager, child, spawn } = makeManager()
    const request = makeRequest()
    tempDirs.push(request.cwd)
    writeFileSync(path.join(request.cwd, "existing.png"), Buffer.from("old"))
    manager.start(request)
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
    child.emitExit(0)
    await vi.waitFor(() => expect(request.onResult).toHaveBeenCalled())
    expect(request.onResult.mock.calls[0][0].artifacts).toEqual([])
  })

  it("collects an existing image when the run overwrites it", async () => {
    const { manager, child, spawn } = makeManager()
    const request = makeRequest()
    tempDirs.push(request.cwd)
    writeFileSync(path.join(request.cwd, "figure.png"), Buffer.from("old"))
    manager.start(request)
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
    writeFileSync(path.join(request.cwd, "figure.png"), Buffer.from("new-image"))
    child.emitExit(0)
    await vi.waitFor(() => expect(request.onResult).toHaveBeenCalled())
    expect(request.onResult.mock.calls[0][0].artifacts).toEqual([
      { name: "figure.png", dataUrl: `data:image/png;base64,${Buffer.from("new-image").toString("base64")}` },
    ])
  })

  it("reports spawn failures as results instead of throwing", async () => {
    const { manager } = makeManager(vi.fn(() => {
      throw new Error("no shell")
    }) as SpawnFn)
    const request = makeRequest()
    tempDirs.push(request.cwd)
    expect(() => manager.start(request)).not.toThrow()
    await vi.waitFor(() => expect(request.onResult).toHaveBeenCalled())
    expect(request.onResult).toHaveBeenCalledWith(
      expect.objectContaining({ exitCode: null, stderr: "no shell", timedOut: false }),
    )
  })

  it("reports child error events and does not double-report on exit", async () => {
    const { manager, child, spawn } = makeManager()
    const request = makeRequest()
    tempDirs.push(request.cwd)
    manager.start(request)
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
    child.emitError(new Error("spawn ENOENT"))
    child.emitExit(1)
    await vi.waitFor(() => expect(request.onResult).toHaveBeenCalled())
    expect(request.onResult).toHaveBeenCalledTimes(1)
    expect(request.onResult.mock.calls[0][0]).toMatchObject({ exitCode: null, stderr: "spawn ENOENT" })
  })

  it("caps captured output at the capture limit", async () => {
    const { manager, child, spawn } = makeManager()
    const request = makeRequest()
    tempDirs.push(request.cwd)
    manager.start(request)
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
    const big = Buffer.alloc(300 * 1024, "a")
    child.stdout.emit(big)
    expect(request.onOutput).toHaveBeenCalledWith("a".repeat(256 * 1024))
    child.emitExit(0)
    return vi.waitFor(() => {
      expect(request.onResult).toHaveBeenCalled()
      const result = request.onResult.mock.calls[0][0]
      expect(result.stdout.length).toBeLessThanOrEqual(256 * 1024)
    })
  })

  it("preserves UTF-8 characters split across output chunks", async () => {
    const { manager, child, spawn } = makeManager()
    const request = makeRequest()
    tempDirs.push(request.cwd)
    manager.start(request)
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
    const bytes = Buffer.from("✓ café")
    child.stdout.emit(bytes.subarray(0, 2))
    child.stdout.emit(bytes.subarray(2))
    child.emitExit(0)
    await vi.waitFor(() => expect(request.onResult).toHaveBeenCalled())
    expect(request.onResult.mock.calls[0][0].stdout).toBe("✓ café")
    expect(request.onOutput.mock.calls.map((call: unknown[]) => String(call[0])).join("")).toBe("✓ café")
  })
})
