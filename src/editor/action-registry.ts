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
  moveBlockUp: {
    id: 'editor.move-block-up',
    label: 'Move Up',
    description: 'Move selected blocks up',
    shortcut: '⌥⇧↑',
    keywords: ['move', 'up', 'reorder', 'block'],
  },
  moveBlockDown: {
    id: 'editor.move-block-down',
    label: 'Move Down',
    description: 'Move selected blocks down',
    shortcut: '⌥⇧↓',
    keywords: ['move', 'down', 'reorder', 'block'],
  },
  editBlockMarkdown: {
    id: 'editor.edit-block-markdown',
    label: 'Edit Markdown source',
    description: 'Edit the selected block as Markdown',
    shortcut: '⌥M',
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
    label: 'Show PDF preview beside editor',
    description: 'Open the PDF preview workspace tab beside the editor',
    keywords: ['view', 'pdf', 'preview'],
  },
  showPdf: {
    id: 'editor.view-pdf',
    label: 'Show PDF preview',
    description: 'Switch to the PDF preview workspace tab',
    keywords: ['view', 'pdf', 'preview'],
  },
  toggleChatSidebar: {
    id: 'editor.toggle-chat-sidebar',
    label: 'Toggle AI Agent',
    description: 'Show or hide the AI agent workspace tab',
    shortcut: '⌘J',
    keywords: ['ai', 'agent', 'chat', 'assistant', 'panel', 'copilot'],
  },
  toggleLeftPanel: {
    id: 'editor.toggle-left-panel',
    label: 'Toggle left panel',
    description: 'Show or hide the left workspace panel',
    shortcut: '⌘\\',
    keywords: ['left', 'panel', 'workspace', 'hide', 'show', 'sidebar'],
  },
  toggleAppSidebar: {
    id: 'editor.toggle-app-sidebar',
    label: 'Toggle sidebar',
    description: 'Show or hide the navigation sidebar',
    shortcut: '⌘\\',
    keywords: ['sidebar', 'navigation', 'documents', 'hide', 'show'],
  },
  toggleBlocksOutline: {
    id: 'editor.toggle-blocks-outline',
    label: 'Toggle blocks outline',
    description: 'Show or hide document block navigation',
    keywords: ['outline', 'navigation', 'blocks', 'view'],
  },
  showBlocksPanel: {
    id: 'editor.view-blocks',
    label: 'Show blocks panel',
    description: 'Open the blocks management panel',
    shortcut: '⌘⇧B',
    keywords: ['blocks', 'panel', 'cards', 'reorder', 'outline', 'structure'],
  },
  bold: {
    id: 'editor.format-bold',
    label: 'Bold',
    description: 'Apply bold formatting',
    shortcut: '⌘B',
    keywords: ['bold', 'format', 'text'],
  },
  italic: {
    id: 'editor.format-italic',
    label: 'Italic',
    description: 'Apply italic formatting',
    shortcut: '⌘I',
    keywords: ['italic', 'format', 'text'],
  },
  underline: {
    id: 'editor.format-underline',
    label: 'Underline',
    description: 'Apply underline formatting',
    shortcut: '⌘U',
    keywords: ['underline', 'format', 'text'],
  },
  strikethrough: {
    id: 'editor.format-strikethrough',
    label: 'Strikethrough',
    description: 'Apply strikethrough formatting',
    shortcut: '⌘⇧M',
    keywords: ['strikethrough', 'format', 'text'],
  },
  inlineCode: {
    id: 'editor.format-code',
    label: 'Inline code',
    description: 'Apply inline code formatting',
    shortcut: '⌘E',
    keywords: ['code', 'inline', 'format'],
  },
  highlight: {
    id: 'editor.format-highlight',
    label: 'Highlight',
    description: 'Apply highlight mark',
    keywords: ['highlight', 'color', 'format'],
  },
} as const

/** Keyboard bindings shared by plugin configuration and their visible UI. */
export const EDITOR_SHORTCUTS = {
  strikethrough: {
    keys: 'mod+shift+m',
    label: '⌘+⇧+M',
  },
  moveUp: {
    keys: 'alt+shift+up',
    label: '⌥+⇧+↑',
  },
  moveDown: {
    keys: 'alt+shift+down',
    label: '⌥+⇧+↓',
  },
} as const

export type EditorActionId = typeof EDITOR_ACTIONS[keyof typeof EDITOR_ACTIONS]['id']
