import type { CommandBus, CommandId } from "./command-bus"

export interface KeyboardCommandBinding {
  id: CommandId
  key: string
  mod?: boolean
  alt?: boolean
  shift?: boolean
}

export interface KeyboardCommandTarget {
  addEventListener(type: "keydown", listener: (event: KeyboardEvent) => void): void
  removeEventListener(type: "keydown", listener: (event: KeyboardEvent) => void): void
}

function normalizedKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key.toLowerCase()
}

export function matchesKeyboardBinding(
  event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">,
  binding: KeyboardCommandBinding,
): boolean {
  return normalizedKey(event.key) === normalizedKey(binding.key)
    && (binding.mod === undefined || (event.metaKey || event.ctrlKey) === binding.mod)
    && (binding.alt === undefined || event.altKey === binding.alt)
    && (binding.shift === undefined || event.shiftKey === binding.shift)
}

export interface KeyboardCommandAdapterOptions {
  bus: CommandBus
  bindings: readonly KeyboardCommandBinding[]
  target?: KeyboardCommandTarget | null
  shouldIgnoreTarget?: (target: EventTarget | null) => boolean
}

export function installKeyboardCommandAdapter({
  bus,
  bindings,
  target = typeof document !== "undefined" ? document : null,
  shouldIgnoreTarget = (eventTarget) => Boolean((eventTarget as HTMLElement | null)?.closest?.("input, textarea, [contenteditable=\"false\"]")),
}: KeyboardCommandAdapterOptions): () => void {
  if (!target) return () => undefined

  const handleKeyDown = (event: KeyboardEvent) => {
    if (shouldIgnoreTarget(event.target)) return
    const binding = bindings.find((candidate) => matchesKeyboardBinding(event, candidate))
    if (!binding || !bus.execute(binding.id, event)) return
    event.preventDefault()
  }

  target.addEventListener("keydown", handleKeyDown)
  return () => target.removeEventListener("keydown", handleKeyDown)
}
