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

export type KeyboardPlatform = "mac" | "other"

function normalizedKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key.toLowerCase()
}

export function matchesKeyboardBinding(
  event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">,
  binding: KeyboardCommandBinding,
  platform: KeyboardPlatform = detectKeyboardPlatform(),
): boolean {
  const platformModifier = platform === "mac" ? event.metaKey : event.ctrlKey

  return normalizedKey(event.key) === normalizedKey(binding.key)
    && (binding.mod === undefined || platformModifier === binding.mod)
    && (binding.alt === undefined || event.altKey === binding.alt)
    && (binding.shift === undefined || event.shiftKey === binding.shift)
}

export function detectKeyboardPlatform(): KeyboardPlatform {
  if (typeof navigator === "undefined") return "other"

  const platform = `${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`
  return /Mac|iPhone|iPad|iPod/i.test(platform) ? "mac" : "other"
}

export interface KeyboardCommandAdapterOptions {
  bus: CommandBus
  bindings: readonly KeyboardCommandBinding[]
  target?: KeyboardCommandTarget | null
  shouldIgnoreTarget?: (target: EventTarget | null) => boolean
  /**
   * Commands that also run from Plate's hidden input, which holds focus while blocks are selected: moving the
   * selected blocks again. Other shortcuts there are Plate's own (undo, copy, delete of the selected blocks).
   */
  blockSelectionCommands?: readonly string[]
  /**
   * Commands about the whole document (Find, Save): they also run while focus is on a button, where a click on a
   * toolbar leaves it. A button does nothing with these keys itself.
   */
  documentCommands?: readonly string[]
}

/** Focus is on a control that takes no text, and in no dialog, menu or list with keys of its own. */
const isOnButton = (target: EventTarget | null) => typeof Element !== "undefined" && target instanceof Element
  && target.closest("button, [role=button]") !== null
  && target.closest("input, textarea, select, [role=dialog], [role=listbox], [role=menu], [role=menuitem], [data-plate-menu], [data-keyboard-shortcuts=\"false\"]") === null

const isShadowInput = (target: EventTarget | null) => typeof Element !== "undefined" && target instanceof Element && target.matches("input.slate-shadow-input")

export function installKeyboardCommandAdapter({
  bus,
  bindings,
  target = typeof document !== "undefined" ? document : null,
  shouldIgnoreTarget = (eventTarget) => {
    if (typeof Element === "undefined" || !(eventTarget instanceof Element)) return false
    return Boolean(eventTarget.closest([
      "input",
      "textarea",
      "select",
      "button",
      "[role=button]",
      "[role=dialog]",
      "[role=listbox]",
      "[role=menu]",
      "[role=menuitem]",
      "[contenteditable=\"false\"]",
      "[data-plate-menu]",
      "[data-keyboard-shortcuts=\"false\"]",
    ].join(", ")))
  },
  blockSelectionCommands = ["editor.move-block-up", "editor.move-block-down"],
  documentCommands = [],
}: KeyboardCommandAdapterOptions): () => void {
  if (!target) return () => undefined

  const handleKeyDown = (event: KeyboardEvent) => {
    // Plate's own shortcut handlers run on the editable before this document
    // listener. Never let a global command shadow a handled editor shortcut.
    if (event.defaultPrevented) return
    const fromBlockSelection = isShadowInput(event.target)
    const fromButton = !fromBlockSelection && shouldIgnoreTarget(event.target)
    if (fromButton && !isOnButton(event.target)) return
    const allowed = fromBlockSelection ? blockSelectionCommands : fromButton ? documentCommands : undefined
    const binding = bindings.find((candidate) => matchesKeyboardBinding(event, candidate) && (!allowed || allowed.includes(candidate.id)))
    if (!binding || !bus.execute(binding.id, event)) return
    event.preventDefault()
  }

  target.addEventListener("keydown", handleKeyDown)
  return () => target.removeEventListener("keydown", handleKeyDown)
}
