import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  CheckIcon,
  ListIcon,
} from "@phosphor-icons/react"

import { CheckmarkIcon, RedoIcon, ToggleIcon, UndoIcon } from "./semantic-icons"

describe("semantic icon aliases", () => {
  it("map product meanings to the canonical Phosphor icons", () => {
    expect(RedoIcon).toBe(ArrowClockwiseIcon)
    expect(UndoIcon).toBe(ArrowCounterClockwiseIcon)
    expect(ToggleIcon).toBe(ListIcon)
    expect(CheckmarkIcon).toBe(CheckIcon)
  })

  it("preserve labelled control accessibility when icons are rendered", () => {
    render(
      <div>
        <button aria-label="Redo" type="button"><RedoIcon /></button>
        <button aria-label="Undo" type="button"><UndoIcon /></button>
        <button aria-label="Toggle" type="button"><ToggleIcon /></button>
        <button aria-label="Checked" type="button"><CheckmarkIcon /></button>
      </div>
    )

    expect(screen.getByRole("button", { name: "Redo" }).querySelector("svg")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Undo" }).querySelector("svg")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Toggle" }).querySelector("svg")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Checked" }).querySelector("svg")).toBeTruthy()
  })
})
