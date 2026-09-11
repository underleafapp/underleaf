export const MENU_ACTIONS = [
  "new-draft",
  "open-file",
  "save",
  "save-as",
  "export-pdf",
  "download-pdf",
  "undo",
  "redo",
  "version-history",
  "start-selection",
  "select-all",
  "deselect-all",
  "delete-selected",
  "show-blocks-toolbar",
  "toggle-preview",
  "show-source-tab",
  "show-agent-tab",
  "theme-light",
  "theme-dark",
  "theme-system",
  "page-numbers",
  "header",
  "footer",
  "syntax-highlighting",
  "line-numbers",
  "help-center",
  "getting-started",
  "block-types",
  "keyboard-shortcuts",
  "about",
  "check-for-updates",
] as const

export type MenuAction = (typeof MENU_ACTIONS)[number]

/** Platform-neutral menu command catalog. Electron contributes labels,
 * accelerators, and native roles; renderer code consumes only these IDs. */
export const DESKTOP_MENU_ACTION_CATALOG: ReadonlyArray<{ id: MenuAction }> =
  MENU_ACTIONS.map((id) => ({ id }))

export const DESKTOP_MENU_ACTION_IDS: ReadonlySet<string> = new Set(
  DESKTOP_MENU_ACTION_CATALOG.map(({ id }) => id),
)

export const MENU_INSERT_BLOCK_TYPES = [
  "toc",
  "section",
  "appendix",
  "pagebreak",
  "hr",
  "code",
  "image",
  "table",
  "math",
  "barchart",
  "mermaid",
  "drawing",
] as const

export type MenuInsertBlockType = (typeof MENU_INSERT_BLOCK_TYPES)[number]
