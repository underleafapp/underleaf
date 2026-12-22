import { describe, expect, it, vi } from "vitest"
import { createCommandBus } from "./command-bus"
import { installKeyboardCommandAdapter, matchesKeyboardBinding } from "./keyboard-adapter"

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

  it("routes keyboard inputs through the bus", () => {
    const bus = createCommandBus()
    const execute = vi.fn()
    bus.register({ id: "editor.save", execute })
    const keyboardCleanup = installKeyboardCommandAdapter({
      bus,
      target: document,
      bindings: [{ id: "editor.save", key: "s", mod: true, alt: false, shift: false }],
    })

    const keyboardEvent = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true })
    document.dispatchEvent(keyboardEvent)

    expect(execute).toHaveBeenCalledTimes(1)
    expect(keyboardEvent.defaultPrevented).toBe(true)
    keyboardCleanup()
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

  it("runs document commands, and only those, from a toolbar button", () => {
    const bus = createCommandBus()
    const find = vi.fn()
    const bold = vi.fn()
    bus.register({ id: "find", execute: find })
    bus.register({ id: "bold", execute: bold })
    const button = document.body.appendChild(document.createElement("button"))
    const dialog = document.body.appendChild(document.createElement("div"))
    dialog.setAttribute("role", "dialog")
    const inDialog = dialog.appendChild(document.createElement("button"))
    const cleanup = installKeyboardCommandAdapter({
      bus, target: document, documentCommands: ["find"],
      bindings: [{ id: "find", key: "f", mod: true }, { id: "bold", key: "b", mod: true }],
    })
    const press = (target: Element, key: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true, cancelable: true }))
    press(button, "f")
    press(button, "b")
    press(inDialog, "f")
    expect(find).toHaveBeenCalledOnce()
    expect(bold).not.toHaveBeenCalled()
    cleanup()
    button.remove()
    dialog.remove()
  })
})
