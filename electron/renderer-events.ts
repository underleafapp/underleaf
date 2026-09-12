import {
  parseDesktopEventPayload,
  type DesktopEventChannel,
  type DesktopEventPayload,
} from "../src/lib/desktop-contract.ts"

export interface RendererEventTarget {
  send(channel: string, payload?: unknown): void
}

/**
 * Typed outbound event port for the main process. All renderer events pass
 * through the shared runtime contract before reaching WebContents, so native
 * services cannot accidentally emit an unregistered channel or payload.
 */
export interface RendererEventPort {
  send<C extends DesktopEventChannel>(
    channel: C,
    payload?: DesktopEventPayload<C>,
  ): void
}

export function createRendererEventPort(
  getTarget: () => RendererEventTarget | null,
): RendererEventPort {
  return {
    send(channel, payload) {
      const target = getTarget()
      if (!target) return
      const parsed = parseDesktopEventPayload(channel, payload)
      target.send(channel, parsed)
    },
  }
}
