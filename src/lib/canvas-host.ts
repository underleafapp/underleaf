import { create } from 'zustand'

interface Host {
  origin: string
  theme?: 'dark' | 'light'
  expand: boolean
  fullscreen: boolean
  message: boolean
}

export const useCanvasHost = create<{ host?: Host }>(() => ({}))

export function connectCanvas(origin: string, context: Omit<Host, 'origin'>) {
  useCanvasHost.setState({ host: { ...context, origin } })
}

export function tellCanvas(action: 'expand' | 'open' | 'ask' | 'tabs', text?: string) {
  const host = useCanvasHost.getState().host
  if (host) window.parent.postMessage({ type: 'underleaf-action', action, text }, host.origin)
}
