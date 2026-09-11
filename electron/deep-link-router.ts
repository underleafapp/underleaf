import { parseDeepLink, type DeepLink } from "./url-scheme.ts"

export interface DeepLinkRouterDeps {
  isAppReady(): boolean
  isRendererReady(): boolean
  isAuthListenerReady(): boolean
  showAndFocus(): void
  openPath(path: string): void | Promise<void>
  sendMenuAction(action: string): void
  sendAuth(callback: { code: string; state: string }): void
}

export interface DeepLinkRouter {
  accept(raw: unknown): void
  drain(): void
  pendingCount(): number
}

/**
 * Converts untrusted protocol strings into typed intents once, queues them
 * across cold start/renderer readiness, and has one delivery path for warm
 * and cold links.
 */
export function createDeepLinkRouter(deps: DeepLinkRouterDeps): DeepLinkRouter {
  const pending: string[] = []
  const pendingAuth: Array<{ code: string; state: string }> = []
  const maxPendingAuth = 4

  const deliver = (link: DeepLink) => {
    if (link.kind === "new") {
      deps.showAndFocus()
      deps.sendMenuAction("new-draft")
      return
    }
    if (link.kind === "auth" && link.code && link.state) {
      deps.showAndFocus()
      if (deps.isRendererReady() && deps.isAuthListenerReady()) {
        deps.sendAuth({ code: link.code, state: link.state })
      } else {
        if (pendingAuth.length >= maxPendingAuth) pendingAuth.shift()
        pendingAuth.push({ code: link.code, state: link.state })
      }
      return
    }
    if (link.kind === "open" && link.path) void deps.openPath(link.path)
  }

  const route = (raw: string) => {
    const parsed = parseDeepLink(raw)
    if (parsed) deliver(parsed)
  }

  return {
    accept: (raw) => {
      if (typeof raw !== "string") return
      if (!deps.isAppReady()) {
        pending.push(raw)
        return
      }
      route(raw)
    },
    drain: () => {
      for (const raw of pending.splice(0)) route(raw)
      if (deps.isRendererReady() && deps.isAuthListenerReady()) {
        for (const callback of pendingAuth.splice(0)) deps.sendAuth(callback)
      }
    },
    pendingCount: () => pending.length + pendingAuth.length,
  }
}
