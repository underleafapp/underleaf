import { describe, it, expect, vi } from "vitest"
import {
  MENU_ACTIONS,
  MENU_INSERT_BLOCK_TYPES,
  type MenuInsertBlockType,
} from "../src/lib/desktop-menu-actions.ts"
import { buildMenuTemplate, collectMenuActionIds } from "./menu.ts"
import type { MenuItemConstructorOptions } from "electron"

function findItem(
  items: MenuItemConstructorOptions[],
  id: string,
): MenuItemConstructorOptions | undefined {
  for (const entry of items) {
    if (entry.id === id) return entry
    if (Array.isArray(entry.submenu)) {
      const nested = findItem(entry.submenu, id)
      if (nested) return nested
    }
  }
  return undefined
}

describe("menu template", () => {
  const send = vi.fn()
  const template = buildMenuTemplate(send)

  it("sends the action id when a menu item is clicked", () => {
    const undo = findItem(template, "undo")
    expect(undo).toBeDefined()
    ;(undo!.click as (() => void))()
    expect(send).toHaveBeenCalledWith("undo")

    const insertCode = findItem(template, "insert-code")
    expect(insertCode).toBeDefined()
    ;(insertCode!.click as (() => void))()
    expect(send).toHaveBeenCalledWith("insert-code")
  })

  it("includes the platform role items", () => {
    const roles: Array<string | undefined> = []
    for (const entry of template) {
      if (Array.isArray(entry.submenu)) {
        roles.push(...entry.submenu.map((sub) => sub.role))
      }
    }
    for (const role of ["about", "quit", "hide", "close", "togglefullscreen"]) {
      expect(roles).toContain(role)
    }
  })
})

describe("menu ↔ renderer contract", () => {
  const template = buildMenuTemplate(() => {})
  const ids = collectMenuActionIds(template)

  it("every menu item action is declared as a renderer-handled action", () => {
    const handled = new Set<string>(MENU_ACTIONS)
    for (const id of ids) {
      if (id.startsWith("insert-")) {
        const type = id.slice("insert-".length)
        expect(MENU_INSERT_BLOCK_TYPES).toContain(type as MenuInsertBlockType)
      } else {
        expect(handled.has(id), `menu item "${id}" has no renderer handler`).toBe(true)
      }
    }
  })

  it("every renderer-handled action has a menu item", () => {
    for (const action of MENU_ACTIONS) {
      expect(ids, `renderer action "${action}" has no menu item`).toContain(action)
    }
  })

  it("every insert block type has a menu item", () => {
    for (const type of MENU_INSERT_BLOCK_TYPES) {
      expect(ids).toContain(`insert-${type}`)
    }
  })

  it("has no duplicate action ids", () => {
    expect(new Set(ids).size).toBe(ids.length)
  })
})
