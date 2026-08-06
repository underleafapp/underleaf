import { isDesktop, type UnderleafDesktopApi } from "./desktop-env"

function getApi(): UnderleafDesktopApi | null {
  if (!isDesktop()) return null
  return window.underleafDesktop ?? null
}

export async function invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const api = getApi()
  if (!api) throw new Error(`desktop.invoke("${cmd}") called outside the desktop app`)
  return api.invoke(cmd, args) as Promise<T>
}

export function on(channel: string, callback: (payload: unknown) => void): () => void {
  const api = getApi()
  if (!api) return () => {}
  return api.on(channel, callback)
}

export async function openExternal(url: string): Promise<void> {
  const api = getApi()
  if (!api) {
    window.open(url, "_blank")
    return
  }
  return api.openExternal(url)
}
