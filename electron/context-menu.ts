import type { MenuItemConstructorOptions } from "electron"

const MAX_SUGGESTIONS = 5

export interface ContextMenuParams {
  misspelledWord?: string
  dictionarySuggestions?: string[]
  editFlags: {
    canCut: boolean
    canCopy: boolean
    canPaste: boolean
    canSelectAll: boolean
  }
}

export interface ContextMenuHandlers {
  correct(word: string): void
  addToDictionary(word: string): void
  cut(): void
  copy(): void
  paste(): void
  selectAll(): void
}

/**
 * Builds the native right-click menu for editable surfaces. Spelling
 * suggestions appear only when the target word is misspelled; edit actions
 * are gated on the renderer-reported edit flags so disabled actions never
 * show up.
 */
export function buildContextMenuTemplate(
  params: ContextMenuParams,
  handlers: ContextMenuHandlers,
): MenuItemConstructorOptions[] {
  const items: MenuItemConstructorOptions[] = []

  const misspelled = params.misspelledWord
  if (misspelled) {
    const suggestions = (params.dictionarySuggestions ?? []).slice(0, MAX_SUGGESTIONS)
    for (const suggestion of suggestions) {
      items.push({ label: suggestion, click: () => handlers.correct(suggestion) })
    }
    if (suggestions.length > 0) {
      items.push({ type: "separator" })
    }
    items.push({
      label: `Add “${misspelled}” to Dictionary`,
      click: () => handlers.addToDictionary(misspelled),
    })
    items.push({ type: "separator" })
  }

  if (params.editFlags.canCut) items.push({ label: "Cut", role: "cut", click: () => handlers.cut() })
  if (params.editFlags.canCopy) items.push({ label: "Copy", role: "copy", click: () => handlers.copy() })
  if (params.editFlags.canPaste) items.push({ label: "Paste", role: "paste", click: () => handlers.paste() })
  if (params.editFlags.canSelectAll) {
    items.push({ label: "Select All", role: "selectAll", click: () => handlers.selectAll() })
  }

  return items
}
