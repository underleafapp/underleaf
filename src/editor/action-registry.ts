/**
 * Canonical names and copy for actions that can be reached from more than one
 * editor surface. UI components provide the icon and execution context, while
 * this registry owns labels and shortcut text so they cannot drift.
 */
export const EDITOR_ACTIONS = {
  duplicateBlocks: {
    id: 'editor.duplicate-blocks',
    label: 'Duplicate',
    description: 'Duplicate the selected blocks',
    shortcut: '⌘D',
    keywords: ['copy', 'clone', 'block'],
  },
  editBlockMarkdown: {
    id: 'editor.edit-block-markdown',
    label: 'Edit Markdown source',
    description: 'Edit the selected block as Markdown',
    keywords: ['source', 'markdown', 'edit', 'block'],
  },
  focusEditor: {
    id: 'editor.focus',
    label: 'Focus editor',
    description: 'Move the caret to the document',
    keywords: ['write', 'caret', 'document'],
  },
  showEditor: {
    id: 'editor.view-editor',
    label: 'Show editor',
    description: 'Switch to the writing view',
    keywords: ['view', 'writing'],
  },
  showSplit: {
    id: 'editor.view-split',
    label: 'Show split view',
    description: 'Show the editor beside the live PDF preview',
    keywords: ['view', 'pdf', 'preview'],
  },
  showPdf: {
    id: 'editor.view-pdf',
    label: 'Show PDF preview',
    description: 'Switch to the PDF preview',
    keywords: ['view', 'pdf', 'preview'],
  },
  toggleFixedToolbar: {
    id: 'editor.toggle-fixed-toolbar',
    label: 'Toggle fixed toolbar',
    description: 'Show or hide the formatting toolbar',
    keywords: ['toolbar', 'formatting', 'view'],
  },
  toggleBlocksOutline: {
    id: 'editor.toggle-blocks-outline',
    label: 'Toggle blocks outline',
    description: 'Show or hide document block navigation',
    keywords: ['outline', 'navigation', 'blocks', 'view'],
  },
} as const

/** Keyboard bindings shared by plugin configuration and their visible UI. */
export const EDITOR_SHORTCUTS = {
  strikethrough: {
    keys: 'mod+shift+m',
    label: '⌘+⇧+M',
  },
} as const

export type EditorActionId = typeof EDITOR_ACTIONS[keyof typeof EDITOR_ACTIONS]['id']
