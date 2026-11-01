import { describe, it, expect, vi } from "vitest"
import {
  DESKTOP_MENU_ACTION_CATALOG,
  MENU_ACTIONS,
  MENU_INSERT_BLOCK_CATALOG,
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

function submenuOf(item: MenuItemConstructorOptions | undefined): MenuItemConstructorOptions[] {
  const submenu = item?.submenu
  return Array.isArray(submenu) ? submenu : []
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

  it("marks document/view toggles as checkable", () => {
    for (const id of [
      "show-blocks-toolbar",
      "toggle-preview",
      "show-source-tab",
      "page-numbers",
      "header",
      "footer",
      "syntax-highlighting",
      "line-numbers",
    ]) {
      expect(findItem(template, id)?.type, `"${id}" should be checkable`).toBe("checkbox")
    }
  })

  it("marks theme choices as a radio group", () => {
    for (const id of ["theme-light", "theme-dark", "theme-system"]) {
      expect(findItem(template, id)?.type, `"${id}" should be a radio item`).toBe("radio")
    }
  })

  it("applies checked state from the options", () => {
    const checkedTemplate = buildMenuTemplate(() => {}, {
      state: { "page-numbers": true, "header": false, "theme-dark": true },
    })
    expect(findItem(checkedTemplate, "page-numbers")?.checked).toBe(true)
    expect(findItem(checkedTemplate, "header")?.checked).toBe(false)
    expect(findItem(checkedTemplate, "theme-dark")?.checked).toBe(true)
    expect(findItem(checkedTemplate, "theme-light")?.checked).toBe(false)
  })

  it("leaves checkable items unchecked when no state is supplied", () => {
    expect(findItem(template, "page-numbers")?.checked).toBe(false)
    expect(findItem(template, "theme-system")?.checked).toBe(false)
  })
})

describe("open recent submenu", () => {
  const recentFile = "/tmp/Documents/Underleaf/report.underleaf"

  it("appears under File when recents exist and opens the picked file", () => {
    const onOpenRecent = vi.fn()
    const template = buildMenuTemplate(() => {}, {
      recents: [recentFile, "/tmp/other.underleaf"],
      onOpenRecent,
    })
    const fileMenu = template.find((entry) => entry.label === "File")
    expect(fileMenu).toBeDefined()
    const recentEntry = submenuOf(fileMenu).find((sub) => sub.label === "Open Recent")
    expect(recentEntry).toBeDefined()
    const recentSubmenu = submenuOf(recentEntry)
    expect(recentSubmenu.map((item) => item.label)).toEqual([
      "report.underleaf",
      "other.underleaf",
      undefined,
      "Clear Recent Documents",
    ])
    ;(recentSubmenu[0]!.click as () => void)()
    expect(onOpenRecent).toHaveBeenCalledWith(recentFile)
  })

  it("caps the recent list at five entries", () => {
    const recents = Array.from({ length: 8 }, (_, i) => `/tmp/doc-${i}.underleaf`)
    const template = buildMenuTemplate(() => {}, { recents, onOpenRecent: vi.fn() })
    const fileMenu = template.find((entry) => entry.label === "File")
    const recentEntry = submenuOf(fileMenu).find((sub) => sub.label === "Open Recent")
    const recentSubmenu = submenuOf(recentEntry)
    expect(recentSubmenu.filter((item) => item.label !== "Clear Recent Documents" && item.type !== "separator")).toHaveLength(5)
  })

  it("clears recents from the submenu", () => {
    const onClearRecents = vi.fn()
    const template = buildMenuTemplate(() => {}, { recents: [recentFile], onClearRecents })
    const fileMenu = template.find((entry) => entry.label === "File")
    const recentEntry = submenuOf(fileMenu).find((sub) => sub.label === "Open Recent")
    const recentSubmenu = submenuOf(recentEntry)
    const clear = recentSubmenu.find((item) => item.label === "Clear Recent Documents")
    ;(clear!.click as () => void)()
    expect(onClearRecents).toHaveBeenCalled()
  })

  it("is omitted when there are no recents", () => {
    for (const recents of [undefined, []]) {
      const template = buildMenuTemplate(() => {}, { recents })
      const fileMenu = template.find((entry) => entry.label === "File")
      expect(submenuOf(fileMenu).some((sub) => sub.label === "Open Recent")).toBe(false)
    }
  })
})

describe("menu accelerators", () => {
  it("has no duplicate accelerator bindings", () => {
    const template = buildMenuTemplate(() => {})
    const accelerators: string[] = []
    for (const entry of template) {
      if (Array.isArray(entry.submenu)) {
        for (const sub of entry.submenu) {
          if (typeof sub.accelerator === "string") accelerators.push(sub.accelerator)
        }
      }
    }
    expect(new Set(accelerators).size).toBe(accelerators.length)
  })

  it("uses the expected accelerators for core actions", () => {
    const template = buildMenuTemplate(() => {})
    expect(findItem(template, "save")?.accelerator).toBe("CmdOrCtrl+S")
    expect(findItem(template, "export-pdf")?.accelerator).toBe("CmdOrCtrl+Return")
    expect(findItem(template, "undo")?.accelerator).toBe("CmdOrCtrl+Z")
    expect(findItem(template, "version-history")).toMatchObject({ label: "Version History…", accelerator: "CmdOrCtrl+Alt+Y" })
  })
})

describe("recents menu edge cases", () => {
  it("basenames paths with trailing slashes", () => {
    const template = buildMenuTemplate(() => {}, {
      recents: ["/tmp/doc.underleaf/"],
      onOpenRecent: vi.fn(),
    })
    const fileMenu = template.find((entry) => entry.label === "File")
    const recentEntry = submenuOf(fileMenu).find((sub) => sub.label === "Open Recent")
    expect(submenuOf(recentEntry)[0].label).toBe("doc.underleaf")
  })

  it("handles root and relative recent paths", () => {
    const template = buildMenuTemplate(() => {}, {
      recents: ["/", "relative.underleaf", ""],
      onOpenRecent: vi.fn(),
    })
    const fileMenu = template.find((entry) => entry.label === "File")
    const recentEntry = submenuOf(fileMenu).find((sub) => sub.label === "Open Recent")
    const labels = submenuOf(recentEntry)
      .filter((item) => typeof item.label === "string" && item.label !== "Clear Recent Documents")
      .map((item) => item.label)
    expect(labels).toEqual(["", "relative.underleaf", ""])
  })
})

describe("menu ↔ renderer contract", () => {
  const template = buildMenuTemplate(() => {})
  const ids = collectMenuActionIds(template)

  it("derives renderer menu IDs and labels from the shared action catalog", () => {
    const rendererIds = ids.filter((id) => !id.startsWith("insert-"))
    expect(rendererIds).toEqual(DESKTOP_MENU_ACTION_CATALOG.map(({ id }) => id))
    for (const action of DESKTOP_MENU_ACTION_CATALOG) {
      expect(findItem(template, action.id)).toMatchObject({ id: action.id, label: action.label })
    }
    for (const { type, label } of MENU_INSERT_BLOCK_CATALOG) {
      expect(findItem(template, `insert-${type}`)).toMatchObject({ id: `insert-${type}`, label })
    }
  })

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
