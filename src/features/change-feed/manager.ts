import type { ChangeFeedPage } from "@underleaf/contracts/agent/change-feed"

type Listener = (page: ChangeFeedPage, signal: AbortSignal) => void | Promise<void>
export interface ChangeFeedPort {
  read(cursor: string | undefined, signal: AbortSignal): Promise<ChangeFeedPage>
  active(accountId: string): boolean
  available(): boolean
  report(error: unknown): void
}
interface Subscription {
  abort: AbortController
  listeners: Set<Listener>
  cursor?: string
  timer?: ReturnType<typeof setTimeout>
  polling: boolean
  failures: number
}

/** One cursor and one request stream per signed-in page, shared by all views. */
export class ChangeFeedManager {
  private readonly subscriptions = new Map<string, Subscription>()
  constructor(private readonly port: ChangeFeedPort, private readonly intervalMs = 3000) {}
  subscribe(accountId: string, listener: Listener): () => void {
    let subscription = this.subscriptions.get(accountId)
    const existing = subscription !== undefined
    if (!subscription) {
      subscription = { abort: new AbortController(), listeners: new Set(), polling: false, failures: 0 }
      this.subscriptions.set(accountId, subscription)
    }
    subscription.listeners.add(listener)
    if (!existing) void this.poll(accountId, subscription)
    return () => {
      subscription.listeners.delete(listener)
      if (subscription.listeners.size !== 0) return
      subscription.abort.abort()
      if (subscription.timer) clearTimeout(subscription.timer)
      if (this.subscriptions.get(accountId) === subscription) this.subscriptions.delete(accountId)
    }
  }
  resume(): void {
    for (const [accountId, subscription] of this.subscriptions) {
      if (subscription.timer) clearTimeout(subscription.timer)
      void this.poll(accountId, subscription)
    }
  }
  private async poll(accountId: string, subscription: Subscription): Promise<void> {
    if (subscription.polling || subscription.abort.signal.aborted) return
    subscription.polling = true
    let delay: number | undefined = this.intervalMs
    try {
      if (!this.port.active(accountId) || !this.port.available()) { delay = undefined; return }
      const page = await this.port.read(subscription.cursor, subscription.abort.signal)
      if (subscription.abort.signal.aborted || !this.port.active(accountId)) return
      for (const listener of [...subscription.listeners]) {
        if (!subscription.listeners.has(listener)) continue
        try { await listener(page, subscription.abort.signal) }
        catch (error) { if (!subscription.abort.signal.aborted) this.port.report(error) }
      }
      subscription.cursor = page.nextCursor
      subscription.failures = 0
      if (page.hasMore) delay = 0
    } catch (error) {
      if (!subscription.abort.signal.aborted) {
        subscription.failures += 1
        delay = Math.min(30_000, this.intervalMs * 2 ** Math.min(subscription.failures, 4))
        this.port.report(error)
      }
    } finally {
      subscription.polling = false
      if (!subscription.abort.signal.aborted && delay !== undefined) subscription.timer = setTimeout(() => { void this.poll(accountId, subscription) }, delay)
    }
  }
}
