import { describe, expect, it } from "vitest"
import { KeyedOperationQueue } from "./operation-queue"

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => { resolve = res })
  return { promise, resolve }
}

describe("KeyedOperationQueue", () => {
  it("orders one key while allowing other keys to proceed", async () => {
    const queue = new KeyedOperationQueue<string>()
    const first = deferred<void>()
    const events: string[] = []

    const one = queue.enqueue("doc", async () => {
      events.push("first:start")
      await first.promise
      events.push("first:end")
    })
    const two = queue.enqueue("doc", async () => { events.push("second") })
    const other = queue.enqueue("other", async () => { events.push("other") })

    await other
    expect(events).toEqual(["first:start", "other"])
    expect(queue.diagnostics()).toEqual([
      { key: "doc", queued: 1, running: true },
    ])

    first.resolve()
    await Promise.all([one, two])
    expect(events).toEqual(["first:start", "other", "first:end", "second"])
    expect(queue.size).toBe(0)
    expect(queue.diagnostics()).toEqual([])
  })

  it("continues after a rejected operation and cleans the key", async () => {
    const queue = new KeyedOperationQueue<string>()
    await expect(queue.enqueue("doc", async () => { throw new Error("broken") })).rejects.toThrow("broken")
    await expect(queue.enqueue("doc", async () => "recovered")).resolves.toBe("recovered")
    expect(queue.size).toBe(0)
  })

  it("skips a cancelled queued operation without blocking its successor", async () => {
    const queue = new KeyedOperationQueue<string>()
    const first = deferred<void>()
    const controller = new AbortController()
    const events: string[] = []
    const running = queue.enqueue("doc", async () => first.promise)
    await Promise.resolve()
    const cancelled = queue.enqueue("doc", async () => { events.push("cancelled") }, { signal: controller.signal })
    const successor = queue.enqueue("doc", async () => { events.push("successor"); return 42 })
    void cancelled.catch(() => undefined)
    void successor.catch(() => undefined)

    expect(queue.cancel("doc")).toBe(3)
    controller.abort()
    first.resolve()
    await running
    await expect(cancelled).rejects.toMatchObject({ name: "AbortError" })
    await expect(successor).rejects.toMatchObject({ name: "AbortError" })
    expect(events).toEqual([])
    expect(queue.size).toBe(0)
  })
})
