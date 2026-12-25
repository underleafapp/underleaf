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
  versionHistory: {
    id: 'editor.version-history',
    label: 'Version history',
    description: 'Restore a saved version',
    shortcut: '⌘⌥Y',
    keywords: ['snapshot', 'restore', 'history'],
  },
  exportDocument: {
    id: 'editor.export',
    label: 'Export document',
    description: 'Download a copy in another format',
    keywords: ['export', 'download', 'pdf', 'word', 'docx', 'google docs', 'markdown', 'html', 'plain text', 'print', 'save'],
  },
  focusEditor: {
    id: 'editor.focus',
    label: 'Focus editor',
    description: 'Move the caret to the document',
    keywords: ['write', 'caret', 'document'],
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
    label: 'Toggle document outline',
    description: 'Open or close the document outline',
    keywords: ['outline', 'navigation', 'blocks', 'view', 'contents'],
  },
  togglePageSettings: {
    id: 'editor.toggle-page-settings',
    label: 'Toggle sidebar',
    description: 'Open or close the sidebar with Chipi, Format and History',
    keywords: ['panel', 'sidebar', 'format', 'page', 'settings', 'theme', 'style', 'font', 'paper', 'margins', 'layout', 'pdf', 'header', 'footer', 'word count', 'info'],
  },
  askAgent: {
    id: 'editor.ask-agent',
    label: 'Ask Chipi',
    description: 'Open Chipi with the current selection',
    keywords: ['chipi', 'agent', 'ai', 'claude', 'codex', 'ask', 'chat', 'assistant', 'rewrite', 'draft'],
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
