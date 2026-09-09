export interface UnderleafDesktopApi {
  invoke(cmd: string, args?: Record<string, unknown>): Promise<unknown>
  on(channel: string, callback: (payload: unknown) => void): () => void
  openExternal(url: string): Promise<void>
  authListenerReady(): Promise<void>
  version?: string
  platform?: string
}

declare global {
  interface Window {
    underleafDesktop?: UnderleafDesktopApi
  }
}

export function isDesktop(): boolean {
  return typeof window !== "undefined" && typeof window.underleafDesktop !== "undefined"
}

export function isMacOS(): boolean {
  return isDesktop() && window.underleafDesktop?.platform === "darwin"
}
