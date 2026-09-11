import { beforeEach, describe, it, expect } from "vitest"
import path from "node:path"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import {
  writeTerminal,
  resizeTerminal,
  runCodeBlock,
  killCodeBlockRun,
  cleanupCodeBlock,
} from "./commands.ts"
import { makeCtx } from "./commands-test-harness.ts"

describe("terminal commands", () => {
  it("writeTerminal writes data to a running terminal", () => {
    const ctx = makeCtx()
    writeTerminal(ctx, { data: "ls\n" })
    expect(ctx.pty.write).toHaveBeenCalledWith("ls\n")
  })

  it("writeTerminal throws when the terminal is not running", () => {
    const ctx = makeCtx()
    ctx.pty.isRunning.mockReturnValue(false)
    expect(() => writeTerminal(ctx, { data: "ls\n" })).toThrow("Terminal is not running")
    expect(ctx.pty.write).not.toHaveBeenCalled()
  })

  it("writeTerminal rejects missing data", () => {
    const ctx = makeCtx()
    expect(() => writeTerminal(ctx, undefined)).toThrow('Missing or invalid "data" argument')
  })

  it("resizeTerminal clamps and floors cols/rows", () => {
    const ctx = makeCtx()
    resizeTerminal(ctx, { cols: 0, rows: 0 })
    expect(ctx.pty.resize).toHaveBeenCalledWith(80, 24)
    resizeTerminal(ctx, { cols: 3.7, rows: "5.1" })
    expect(ctx.pty.resize).toHaveBeenCalledWith(3, 5)
    resizeTerminal(ctx, {})
    expect(ctx.pty.resize).toHaveBeenCalledWith(80, 24)
    resizeTerminal(ctx, { cols: Number.NaN, rows: Number.NaN })
    expect(ctx.pty.resize).toHaveBeenCalledWith(80, 24)
  })

  it("resizeTerminal throws when the terminal is not running", () => {
    const ctx = makeCtx()
    ctx.pty.isRunning.mockReturnValue(false)
    expect(() => resizeTerminal(ctx, { cols: 80, rows: 24 })).toThrow("Terminal is not running")
    expect(ctx.pty.resize).not.toHaveBeenCalled()
  })
})

describe("runCodeBlock", () => {
  const tempDirs: string[] = []
  beforeEach(() => {
    for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
    tempDirs.length = 0
  })

  function makeBlockCtx(): ReturnType<typeof makeCtx> {
    const ctx = makeCtx()
    const dir = mkdtempSync(path.join(tmpdir(), "code-blocks-"))
    tempDirs.push(dir)
    ctx.runsDir = dir
    return ctx
  }

  it("starts a captured run and returns run_id + file_path + short command", () => {
    const ctx = makeBlockCtx()
    const result = runCodeBlock(ctx, { draftId: "draft-1", blockId: "my block!", code: "print(1)", language: "python", args: "" })
    expect(ctx.runs.start).toHaveBeenCalledTimes(1)
    const request = ctx.runs.start.mock.calls[0][0]
    expect(request.command).toBe("python3 'my_block_.py'")
    expect(request.cwd).toBe(path.join(ctx.runsDir, "draft-1", "my_block_"))
    expect(request.shell).toBe("/bin/zsh")
    expect(request.timeoutMs).toBe(60_000)
    expect(request.onOutput).toBeTypeOf("function")
    expect(request.onResult).toBeTypeOf("function")
    expect(typeof result.run_id).toBe("string")
    expect(result.file_path).toContain("my_block_.py")
    expect(result.command).toBe("python3 'my_block_.py'")
    expect(ctx.pty.write).not.toHaveBeenCalled()
  })

  it("requires an immutable draft id", () => {
    const ctx = makeBlockCtx()
    expect(() => runCodeBlock(ctx, { blockId: "b2", code: "x", language: "python", args: "" })).toThrow('Missing or invalid "draftId" argument')
  })

  it("uses immutable draft and block ids when supplied", () => {
    const ctx = makeBlockCtx()
    runCodeBlock(ctx, {
      draftId: "draft-a",
      draftTitle: "Same title",
      blockName: "Same name",
      blockId: "block-a",
      code: "x",
      language: "python",
      args: "",
    })
    expect(ctx.runs.start.mock.calls[0][0].cwd).toBe(path.join(ctx.runsDir, "draft-a", "block-a"))
  })

  it("streams output, cleans its workspace, then reports the result", async () => {
    const ctx = makeBlockCtx()
    const { run_id } = runCodeBlock(ctx, { draftId: "draft", blockId: "b", code: "print(1)", language: "python", args: "" })
    const request = ctx.runs.start.mock.calls[0][0]
    request.onOutput("hello\n")
    expect(ctx.send).toHaveBeenCalledWith("run-output", { run_id, data: Buffer.from("hello\n").toString("base64") })
    const result = { exitCode: 0, timedOut: false, stdout: "hello\n", stderr: "", durationMs: 12, artifacts: [] }
    await request.onResult(result)
    expect(ctx.fs.rm).toHaveBeenCalledWith(path.join(ctx.runsDir, "draft", "b"), { recursive: true, force: true })
    expect(ctx.send).toHaveBeenCalledWith("run-result", { run_id, language: "python", ...result })
  })

  it("rejects a run while another run is in progress", () => {
    const ctx = makeBlockCtx()
    ctx.runs.start.mockImplementation(() => {
      throw new Error("A code run is already in progress")
    })
    expect(() => runCodeBlock(ctx, { draftId: "draft", blockId: "b", code: "x", language: "python", args: "" })).toThrow(
      "A code run is already in progress",
    )
  })

  it("validates code/language/args arguments", () => {
    const ctx = makeBlockCtx()
    expect(() => runCodeBlock(ctx, { draftId: "draft", blockId: "b", code: "x" })).toThrow('Missing or invalid "code"/"language"/"args" arguments')
    expect(() => runCodeBlock(ctx, { draftId: "draft", blockId: "b", language: "python", args: "" })).toThrow('Missing or invalid "code"/"language"/"args" arguments')
    expect(ctx.runs.start).not.toHaveBeenCalled()
  })

  it("keeps the sanitized block dir inside runsDir", () => {
    const ctx = makeBlockCtx()
    const { file_path } = runCodeBlock(ctx, { draftId: "draft", blockId: "../evil", code: "x", language: "python", args: "" })
    const resolved = path.resolve(file_path)
    expect(resolved.startsWith(path.resolve(ctx.runsDir) + path.sep)).toBe(true)
    expect(path.basename(path.dirname(file_path))).toBe(".._evil")
  })
})

describe("killCodeBlockRun", () => {
  it("kills the active run", () => {
    const ctx = makeCtx()
    killCodeBlockRun(ctx)
    expect(ctx.runs.kill).toHaveBeenCalled()
  })

  it("propagates the no-active-run error", () => {
    const ctx = makeCtx()
    ctx.runs.kill.mockImplementation(() => {
      throw new Error("No code run in progress")
    })
    expect(() => killCodeBlockRun(ctx)).toThrow("No code run in progress")
  })
})

describe("cleanupCodeBlock", () => {
  it("removes the run workspace recursively", async () => {
    const ctx = makeCtx()
    await cleanupCodeBlock(ctx, { draftId: "draft", blockId: "b1" })
    expect(ctx.fs.rm).toHaveBeenCalledWith(path.join("/Documents/Underleaf/Runs", "draft", "b1"), { recursive: true, force: true })
  })

  it("rejects cleanup without an immutable draft id", async () => {
    const ctx = makeCtx()
    await expect(cleanupCodeBlock(ctx, { blockId: "b1" })).rejects.toThrow('Missing or invalid "draftId" argument')
  })

  it("wraps fs errors", async () => {
    const ctx = makeCtx()
    ctx.fs.rm.mockRejectedValue(new Error("EPERM"))
    await expect(cleanupCodeBlock(ctx, { draftId: "draft", blockId: "b1" })).rejects.toThrow("Failed to clean up code block: EPERM")
  })
})
