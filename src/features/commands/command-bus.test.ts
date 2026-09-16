import { describe, expect, it, vi } from "vitest"
import { createCommandBus } from "./command-bus"
import { installKeyboardCommandAdapter, matchesKeyboardBinding } from "./keyboard-adapter"
import { installMenuCommandAdapter, resolveMenuCommandId } from "./menu-adapter"

describe("command bus", () => {
  it("dispatches registered commands and respects replacement cleanup", () => {
    const bus = createCommandBus()
    const first = vi.fn()
    const second = vi.fn()
    const disposeFirst = bus.register({ id: "save", execute: first })
    bus.register({ id: "save", execute: second })
    disposeFirst()
    expect(bus.execute("save")).toBe(true)
    expect(second).toHaveBeenCalledOnce()
    expect(first).not.toHaveBeenCalled()
  })

  it("returns false for missing or disabled commands", () => {
    const bus = createCommandBus()
    bus.register({ id: "disabled", canExecute: () => false, execute: vi.fn() })
    expect(bus.execute("missing")).toBe(false)
    expect(bus.execute("disabled")).toBe(false)
  })
})

describe("command adapters", () => {
  it("matches canonical keyboard modifier policy", () => {
    expect(matchesKeyboardBinding(
      { key: "s", metaKey: false, ctrlKey: true, altKey: false, shiftKey: false },
      { id: "editor.save", key: "s", mod: true, alt: false, shift: false },
      "other",
    )).toBe(true)
    expect(matchesKeyboardBinding(
      { key: "s", metaKey: true, ctrlKey: false, altKey: false, shiftKey: true },
      { id: "editor.save", key: "s", mod: true, alt: false, shift: false },
      "mac",
    )).toBe(false)
    expect(matchesKeyboardBinding(
      { key: "s", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false },
      { id: "editor.save", key: "s", mod: true, alt: false, shift: false },
      "mac",
    )).toBe(true)
    expect(matchesKeyboardBinding(
      { key: "s", metaKey: false, ctrlKey: true, altKey: false, shiftKey: false },
      { id: "editor.save", key: "s", mod: true, alt: false, shift: false },
      "mac",
    )).toBe(false)
  })

  it("routes keyboard and menu inputs through the same bus", () => {
    const bus = createCommandBus()
    const execute = vi.fn()
    bus.register({ id: "editor.save", execute })
    const keyboardCleanup = installKeyboardCommandAdapter({
      bus,
      target: document,
      bindings: [{ id: "editor.save", key: "s", mod: true, alt: false, shift: false }],
    })
    const menuCleanup = installMenuCommandAdapter(bus, window)

    const keyboardEvent = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true })
    document.dispatchEvent(keyboardEvent)
    window.dispatchEvent(new CustomEvent("underleaf:menu-action", { detail: "save" }))

    expect(execute).toHaveBeenCalledTimes(2)
    expect(keyboardEvent.defaultPrevented).toBe(true)
    expect(resolveMenuCommandId("save")).toBe("editor.save")
    keyboardCleanup()
    menuCleanup()
  })

  it("does not steal handled events or shortcuts from menus and dialogs", () => {
    const bus = createCommandBus()
    const execute = vi.fn()
    bus.register({ id: "editor.save", execute })
    const cleanup = installKeyboardCommandAdapter({
      bus,
      target: document,
      bindings: [{ id: "editor.save", key: "s", mod: true, alt: false, shift: false }],
    })

    const handledEvent = new KeyboardEvent("keydown", {
      key: "s",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    handledEvent.preventDefault()
    document.dispatchEvent(handledEvent)

    const button = document.createElement("button")
    document.body.append(button)
    const buttonEvent = new KeyboardEvent("keydown", {
      key: "s",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    button.dispatchEvent(buttonEvent)

    expect(execute).not.toHaveBeenCalled()
    cleanup()
    button.remove()
  })
})
