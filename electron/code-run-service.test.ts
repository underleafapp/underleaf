import { describe, expect, it, vi } from "vitest"
import { createCodeRunService } from "./code-run-service.ts"
import type { CodeRunManager, CodeRunResult } from "./code-run.ts"

function fakeManager() {
  let running = false
  let result: ((value: CodeRunResult) => void) | undefined
  const manager: CodeRunManager & { finish(): void } = {
    start: vi.fn((request) => {
      running = true
      result = (value) => void request.onResult(value)
    }),
    kill: vi.fn(),
    isRunning: vi.fn(() => running),
    finish: () => {
      running = false
      result?.({ exitCode: 0, timedOut: false, stdout: "", stderr: "", durationMs: 1, artifacts: [] })
    },
  }
  return manager
}

const request = (runId: string, onResult = vi.fn()) => ({
  runId,
  cwd: "/tmp",
  command: "true",
  shell: "/bin/sh",
  timeoutMs: 10,
  onOutput: vi.fn(),
  onResult,
})

describe("code run service", () => {
  it("tracks concurrent runs by id and removes them after completion", async () => {
    const first = fakeManager()
    const second = fakeManager()
    const service = createCodeRunService({ createManager: vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second) })
    const firstResult = vi.fn()
    service.start(request("first", firstResult))
    service.start(request("second"))
    expect(service.activeRunIds()).toEqual(["first", "second"])
    first.finish()
    await Promise.resolve()
    expect(firstResult).toHaveBeenCalledOnce()
    expect(service.activeRunIds()).toEqual(["second"])
  })

  it("cancels a specific run without affecting its sibling", () => {
    const first = fakeManager()
    const second = fakeManager()
    const service = createCodeRunService({ createManager: vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second) })
    service.start(request("first"))
    service.start(request("second"))
    service.cancel("first")
    expect(first.kill).toHaveBeenCalledOnce()
    expect(second.kill).not.toHaveBeenCalled()
  })

  it("disposes every active run during application shutdown", () => {
    const first = fakeManager()
    const second = fakeManager()
    const service = createCodeRunService({ createManager: vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second) })
    service.start(request("first"))
    service.start(request("second"))

    service.disposeAll()

    expect(first.kill).toHaveBeenCalledOnce()
    expect(second.kill).toHaveBeenCalledOnce()
    expect(service.activeRunIds()).toEqual([])
  })
})
