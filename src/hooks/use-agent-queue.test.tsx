import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { TurnPhase } from "@/components/agent-controller"
import { useAgentQueue } from "./use-agent-queue"

const item = {
  id: "q",
  sessionId: "s",
  clientMessageId: "c",
  message: "Followup",
  attachments: [],
  position: 0,
  status: "pending" as const,
  createdAt: 1,
  updatedAt: 1,
}

const options = {
  sessionId: "s",
  draftId: "d",
  activeTurnId: "t",
  turnPhase: "running" as const,
  hasDocumentConflict: false,
  onStartQueuedTurn: vi.fn(async () => true),
}

afterEach(() => vi.unstubAllGlobals())

describe("queue concurrency", () => {
  it("promotes at most once before React renders the promoting state", async () => {
    let finish!: (ok: boolean) => void
    const start = vi.fn(
      () => new Promise<boolean>((resolve) => {
        finish = resolve
      }),
    )
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ queueRevision: 1, submissions: [item] }))),
    )

    const { result } = renderHook(() =>
      useAgentQueue({ ...options, onStartQueuedTurn: start }),
    )
    await waitFor(() => expect(result.current.submissions).toHaveLength(1))

    let first!: Promise<boolean>
    let second!: Promise<boolean>
    act(() => {
      first = result.current.promoteNext("q", true)
      second = result.current.promoteNext("q", true)
    })

    expect(start).toHaveBeenCalledOnce()
    await expect(second).resolves.toBe(false)
    await act(async () => {
      finish(true)
      await first
    })
  })

  it("ignores an old session's queue response after switching conversations", async () => {
    let finish!: (response: Response) => void
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        url.includes("/s/queue")
          ? new Promise<Response>((resolve) => {
              finish = resolve
            })
          : Promise.resolve(new Response(JSON.stringify({ queueRevision: 2, submissions: [] }))),
      ),
    )

    const { result, rerender } = renderHook(
      ({ sessionId }) => useAgentQueue({ ...options, sessionId }),
      { initialProps: { sessionId: "s" } },
    )
    rerender({ sessionId: "new" })

    await waitFor(() => expect(result.current.queueRevision).toBe(2))
    await act(async () => {
      finish(new Response(JSON.stringify({ queueRevision: 1, submissions: [item] })))
    })

    expect(result.current.submissions).toEqual([])
    expect(result.current.queueRevision).toBe(2)
  })

  it("does not promote a previous session's queued item during the reset", async () => {
    const start = vi.fn(async () => true)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ queueRevision: 1, submissions: [item] }))),
    )

    const { result, rerender } = renderHook(
      ({ sessionId, activeTurnId, turnPhase }: {
        sessionId: string
        activeTurnId: string | null
        turnPhase: TurnPhase
      }) =>
        useAgentQueue({
          ...options,
          sessionId,
          activeTurnId,
          turnPhase,
          isExistingSession: false,
          onStartQueuedTurn: start,
        }),
      {
        initialProps: {
          sessionId: "s",
          activeTurnId: "old-turn",
          turnPhase: "running" as const,
        },
      },
    )

    await act(async () => {
      await result.current.fetchQueue()
    })
    expect(result.current.submissions).toEqual([item])

    rerender({ sessionId: "new", activeTurnId: null, turnPhase: "idle" })

    expect(start).not.toHaveBeenCalled()
    await waitFor(() => expect(result.current.submissions).toEqual([]))
    expect(start).not.toHaveBeenCalled()
  })

  it("clears a stale loading indicator after the session is removed", async () => {
    let finish!: (response: Response) => void
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve
          }),
      ),
    )

    const { result, rerender } = renderHook(
      ({ sessionId }: { sessionId: string | null }) => useAgentQueue({ ...options, sessionId }),
      { initialProps: { sessionId: "s" } },
    )

    await waitFor(() => expect(result.current.isLoading).toBe(true))
    rerender({ sessionId: null })

    await waitFor(() => expect(result.current.isLoading).toBe(false))
    await act(async () => {
      finish(new Response(JSON.stringify({ queueRevision: 1, submissions: [item] })))
    })
  })

  it("pauses draining when recovery begins on a failed turn", async () => {
    const { result } = renderHook(() =>
      useAgentQueue({
        ...options,
        activeTurnId: null,
        turnPhase: "failed",
        isExistingSession: false,
      }),
    )

    await waitFor(() => expect(result.current.isDrainingPaused).toBe(true))
    expect(result.current.pauseReason).toBe("turn_failed")
  })

  it("does not report a stale turn as terminal after switching conversations", async () => {
    let finishSteer!: (response: Response) => void
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.includes("/turns/t/steer")) {
          return new Promise<Response>((resolve) => {
            finishSteer = resolve
          })
        }
        return Promise.resolve(new Response(JSON.stringify({ queueRevision: 0, submissions: [] })))
      }),
    )

    const { result, rerender } = renderHook(
      ({ sessionId }) => useAgentQueue({ ...options, sessionId }),
      { initialProps: { sessionId: "s" } },
    )

    let steering!: ReturnType<typeof result.current.steerActiveTurn>
    act(() => {
      steering = result.current.steerActiveTurn("Use a different structure")
    })
    rerender({ sessionId: "new" })

    await act(async () => {
      finishSteer(new Response(JSON.stringify({ error: "Turn already completed" }), { status: 409 }))
    })

    await expect(steering).resolves.toEqual({ ok: false, error: "Conversation changed" })
  })

  it("does not let a late reorder response overwrite another conversation", async () => {
    let finish!: (response: Response) => void
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.endsWith("/reorder")) {
          return new Promise<Response>((resolve) => {
            finish = resolve
          })
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              queueRevision: url.includes("/new/") ? 10 : 1,
              submissions: url.includes("/new/") ? [] : [item],
            }),
          ),
        )
      }),
    )

    const { result, rerender } = renderHook(
      ({ sessionId }) => useAgentQueue({ ...options, sessionId }),
      { initialProps: { sessionId: "s" } },
    )
    await waitFor(() => expect(result.current.submissions).toHaveLength(1))

    let pending!: Promise<boolean>
    act(() => {
      pending = result.current.reorderSubmissions(["q"])
    })
    rerender({ sessionId: "new" })

    await waitFor(() => expect(result.current.queueRevision).toBe(10))
    await act(async () => {
      finish(new Response(JSON.stringify({ queueRevision: 2, submissions: [item] })))
      await pending
    })

    expect(result.current.submissions).toEqual([])
    expect(result.current.queueRevision).toBe(10)
  })

  it("restores the authoritative item and clears undo after a failed removal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "DELETE") return new Response("backend details", { status: 503 })
        return new Response(JSON.stringify({ queueRevision: 1, submissions: [item] }))
      }),
    )

    const { result } = renderHook(() => useAgentQueue({ ...options, activeTurnId: "t", turnPhase: "running" }))
    await waitFor(() => expect(result.current.submissions).toHaveLength(1))

    await act(async () => {
      await expect(result.current.removeSubmission("q")).resolves.toBe(false)
    })

    expect(result.current.submissions).toEqual([item])
    expect(result.current.lastRemovedItem).toBeNull()
  })
})
