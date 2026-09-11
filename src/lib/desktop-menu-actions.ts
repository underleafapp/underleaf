/**
 * Platform-neutral metadata for the native application menu. Electron owns
 * only native presentation details such as accelerators and roles; labels,
 * IDs, ordering, and renderer-facing item kinds live here.
 */
export const DESKTOP_MENU_ACTION_CATALOG = [
  { id: "new-draft", label: "New Draft", section: "file", kind: "item" },
  { id: "open-file", label: "Open File…", section: "file", kind: "item", separatorBefore: true, after: "open-recent" },
  { id: "save", label: "Save", section: "file", kind: "item", separatorBefore: true },
  { id: "save-as", label: "Save As…", section: "file", kind: "item" },
  { id: "export-pdf", label: "Export PDF", section: "file", kind: "item", separatorBefore: true },
  { id: "download-pdf", label: "Download PDF", section: "file", kind: "item" },

  { id: "undo", label: "Undo", section: "edit", kind: "item" },
  { id: "redo", label: "Redo", section: "edit", kind: "item" },
  { id: "version-history", label: "Version History", section: "edit", kind: "item", separatorBefore: true, beforeNativeRoles: "clipboard" },
  { id: "start-selection", label: "Start Block Selection", section: "edit", kind: "item", separatorBefore: true },
  { id: "select-all", label: "Select All Blocks", section: "edit", kind: "item" },
  { id: "deselect-all", label: "Deselect All Blocks", section: "edit", kind: "item" },
  { id: "delete-selected", label: "Delete Selected Blocks", section: "edit", kind: "item" },

  { id: "theme-light", label: "Light", section: "view", kind: "radio", group: "theme" },
  { id: "theme-dark", label: "Dark", section: "view", kind: "radio", group: "theme" },
  { id: "theme-system", label: "System", section: "view", kind: "radio", group: "theme" },
  { id: "show-blocks-toolbar", label: "Show Blocks Toolbar", section: "view", kind: "checkbox", separatorBefore: true },
  { id: "toggle-preview", label: "Show PDF Preview", section: "view", kind: "checkbox" },
  { id: "show-source-tab", label: "Show Source Tab", section: "view", kind: "checkbox" },
  { id: "show-agent-tab", label: "Show Agent Tab", section: "view", kind: "checkbox" },

  { id: "page-numbers", label: "Page Numbers", section: "document", kind: "checkbox" },
  { id: "header", label: "Header", section: "document", kind: "checkbox" },
  { id: "footer", label: "Footer", section: "document", kind: "checkbox" },
  { id: "syntax-highlighting", label: "Syntax Highlighting", section: "document", kind: "checkbox" },
  { id: "line-numbers", label: "Line Numbers", section: "document", kind: "checkbox" },

  { id: "help-center", label: "Help Center", section: "help", kind: "item" },
  { id: "getting-started", label: "Getting Started", section: "help", kind: "item", separatorBefore: true },
  { id: "block-types", label: "Block Types Guide", section: "help", kind: "item" },
  { id: "keyboard-shortcuts", label: "Keyboard Shortcuts", section: "help", kind: "item" },
  { id: "check-for-updates", label: "Check for Updates…", section: "help", kind: "item", separatorBefore: true },
  { id: "about", label: "About Underleaf", section: "help", kind: "item", separatorBefore: true },
] as const

export type MenuAction = (typeof DESKTOP_MENU_ACTION_CATALOG)[number]["id"]
export type DesktopMenuSection = (typeof DESKTOP_MENU_ACTION_CATALOG)[number]["section"]
export type DesktopMenuAction = (typeof DESKTOP_MENU_ACTION_CATALOG)[number]

/** Kept as a compatibility view for renderer handlers and existing contracts. */
export const MENU_ACTIONS: readonly MenuAction[] = DESKTOP_MENU_ACTION_CATALOG.map(({ id }) => id)

export const DESKTOP_MENU_ACTION_IDS: ReadonlySet<string> = new Set(MENU_ACTIONS)

export const MENU_INSERT_BLOCK_CATALOG = [
  { type: "toc", label: "Table of Contents" },
  { type: "section", label: "Section" },
  { type: "appendix", label: "Appendix" },
  { type: "pagebreak", label: "Page Break" },
  { type: "hr", label: "Divider" },
  { type: "code", label: "Code Block" },
  { type: "image", label: "Image" },
  { type: "table", label: "Table" },
  { type: "math", label: "Math" },
  { type: "barchart", label: "Bar Chart" },
  { type: "mermaid", label: "Mermaid Diagram" },
  { type: "drawing", label: "Drawing" },
] as const

export const MENU_INSERT_BLOCK_TYPES = MENU_INSERT_BLOCK_CATALOG.map(({ type }) => type)
export type MenuInsertBlockType = (typeof MENU_INSERT_BLOCK_CATALOG)[number]["type"]
