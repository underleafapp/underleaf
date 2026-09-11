import { describe, expect, it, vi } from "vitest"
import { createDeepLinkRouter } from "./deep-link-router.ts"

function makeDeps() {
  let ready = false
  let renderer = false
  let auth = false
  return {
    state: { setReady: (value: boolean) => { ready = value }, setRenderer: (value: boolean) => { renderer = value }, setAuth: (value: boolean) => { auth = value } },
    deps: {
      isAppReady: () => ready,
      isRendererReady: () => renderer,
      isAuthListenerReady: () => auth,
      showAndFocus: vi.fn(),
      openPath: vi.fn(),
      sendMenuAction: vi.fn(),
      sendAuth: vi.fn(),
    },
  }
}

describe("deep-link router", () => {
  it("uses the same parser and delivery path for a cold new link", () => {
    const { deps, state } = makeDeps()
    const router = createDeepLinkRouter(deps)
    router.accept("underleaf://new")
    expect(router.pendingCount()).toBe(1)
    state.setReady(true)
    router.drain()
    expect(deps.showAndFocus).toHaveBeenCalledOnce()
    expect(deps.sendMenuAction).toHaveBeenCalledWith("new-draft")
  })

  it("holds auth until both renderer and listener are ready", () => {
    const { deps, state } = makeDeps()
    const router = createDeepLinkRouter(deps)
    state.setReady(true)
    router.accept(`underleaf://auth?code=${"a".repeat(43)}&state=${"b".repeat(43)}`)
    expect(deps.sendAuth).not.toHaveBeenCalled()
    state.setRenderer(true)
    state.setAuth(true)
    router.drain()
    expect(deps.sendAuth).toHaveBeenCalledWith({ code: "a".repeat(43), state: "b".repeat(43) })
  })
})
