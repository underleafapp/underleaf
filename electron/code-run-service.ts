import { createCodeRunManager, type CodeRunManager, type CodeRunRequest } from "./code-run.ts"

export type CodeRunId = string & { readonly __brand: "CodeRunId" }

export interface CodeRunService {
  start(request: CodeRunRequest): void
  /** Cancels the requested run, or the only active run for legacy callers. */
  cancel(runId?: string): void
  kill(): void
  disposeAll(): void
  isRunning(runId?: string): boolean
  activeRunIds(): string[]
}

export interface CodeRunServiceOptions {
  createManager?: () => CodeRunManager
}

/**
 * Run lifecycle is keyed by the run id returned to the renderer. Each run
 * owns its manager, so independent blocks can execute concurrently while
 * cancellation and completion cleanup remain deterministic.
 */
export function createCodeRunService(options: CodeRunServiceOptions = {}): CodeRunService {
  const createManager = options.createManager ?? (() => createCodeRunManager())
  const managers = new Map<string, CodeRunManager>()

  return {
    start: (request) => {
      if (!request.runId || managers.has(request.runId)) {
        throw new Error("A code run with this id is already in progress")
      }
      const manager = createManager()
      managers.set(request.runId, manager)
      try {
        manager.start({
          ...request,
          onResult: async (result) => {
            try {
              await request.onResult(result)
            } finally {
              if (managers.get(request.runId) === manager) managers.delete(request.runId)
            }
          },
        })
      } catch (error) {
        managers.delete(request.runId)
        throw error
      }
    },
    cancel: (runId) => {
      const target = runId ? managers.get(runId) : [...managers.values()].at(-1)
      if (!target) throw new Error("No code run in progress")
      target.kill()
    },
    kill: () => {
      const target = [...managers.values()].at(-1)
      if (!target) throw new Error("No code run in progress")
      target.kill()
    },
    disposeAll: () => {
      const active = [...managers.values()]
      managers.clear()
      for (const manager of active) manager.kill()
    },
    isRunning: (runId) => runId ? managers.get(runId)?.isRunning() ?? false : managers.size > 0,
    activeRunIds: () => [...managers.keys()],
  }
}
