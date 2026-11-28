import type { Window } from "happy-dom"
import { File } from "node:buffer"

/** Install only the DOM globals needed by a private parser worker. */
export function installImportDomGlobals(window: Window): () => void {
  const globals = globalThis as unknown as Record<string, unknown>
  const values: Record<string, unknown> = {
    window,
    document: window.document,
    DOMParser: window.DOMParser,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    HTMLImageElement: window.HTMLImageElement,
    Node: window.Node,
    File,
  }
  const previous = new Map<string, PropertyDescriptor | undefined>()
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globals, key))
    Object.defineProperty(globals, key, { configurable: true, writable: true, value })
  }
  return () => {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globals, key, descriptor)
      else Reflect.deleteProperty(globals, key)
    }
  }
}
