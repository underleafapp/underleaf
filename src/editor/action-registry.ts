import type { DocumentCommand } from "./document/commands"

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

export type EditorActionContext = 'editor' | 'document' | 'selection' | 'workspace'

export interface EditorActionDefinition<TPayload = unknown> {
  id: string
  label: string
  description: string
  shortcut?: string
  keywords: readonly string[]
  contexts: readonly EditorActionContext[]
  commandType?: DocumentCommand['type']
  createCommand?: (payload: TPayload) => DocumentCommand
}

export function defineEditorAction<TPayload>(
  definition: EditorActionDefinition<TPayload>,
): EditorActionDefinition<TPayload> {
  return Object.freeze({
    ...definition,
    keywords: Object.freeze([...definition.keywords]),
    contexts: Object.freeze([...definition.contexts]),
  })
}

export interface InsertNodesActionInput {
  nodes: unknown[]
  beforeId?: string
  afterId?: string
  select?: boolean
}

export interface ReplaceNodeActionInput {
  nodeId: string
  node: unknown
  select?: boolean
}

export interface TargetedNodeIdsActionInput {
  nodeIds: string[]
}

export interface MoveNodesActionInput extends TargetedNodeIdsActionInput {
  beforeId?: string
  afterId?: string
}

export interface WrapNodesActionInput extends TargetedNodeIdsActionInput {
  wrapper: Record<string, unknown>
  select?: boolean
}

export interface InsertTableActionInput {
  rows: number
  columns: number
  beforeId?: string
  afterId?: string
  header?: boolean
  select?: boolean
}

/** Typed document commands exposed through the shared searchable action catalog. */
export const DOCUMENT_ACTIONS = {
  insertNodes: defineEditorAction<InsertNodesActionInput>({
    id: 'editor.document.insert-nodes',
    label: 'Insert blocks',
    description: 'Insert complete native Plate nodes at a document anchor',
    keywords: ['insert', 'block', 'add', 'document'],
    contexts: ['editor', 'document'],
    commandType: 'insertNodes',
    createCommand: (input) => ({ type: 'insertNodes', ...input }),
  }),
  replaceNode: defineEditorAction<ReplaceNodeActionInput>({
    id: 'editor.document.replace-node',
    label: 'Replace block',
    description: 'Replace one native Plate node while retaining its stable ID',
    keywords: ['replace', 'block', 'document'],
    contexts: ['editor', 'document'],
    commandType: 'replaceNode',
    createCommand: (input) => ({ type: 'replaceNode', ...input }),
  }),
  removeNodes: defineEditorAction<TargetedNodeIdsActionInput>({
    id: 'editor.document.remove-nodes',
    label: 'Delete blocks',
    description: 'Delete top-level document nodes by stable ID',
    keywords: ['delete', 'remove', 'block', 'document'],
    contexts: ['editor', 'document', 'selection'],
    commandType: 'removeNodes',
    createCommand: (input) => ({ type: 'removeNodes', ...input }),
  }),
  moveNodes: defineEditorAction<MoveNodesActionInput>({
    id: 'editor.document.move-nodes',
    label: 'Move blocks',
    description: 'Move selected top-level nodes while preserving their order and IDs',
    keywords: ['move', 'reorder', 'block', 'document'],
    contexts: ['editor', 'document', 'selection'],
    commandType: 'moveNodes',
    createCommand: (input) => ({ type: 'moveNodes', ...input }),
  }),
  wrapNodes: defineEditorAction<WrapNodesActionInput>({
    id: 'editor.document.wrap-nodes',
    label: 'Wrap blocks',
    description: 'Wrap selected nodes in a canonical Plate container',
    keywords: ['wrap', 'group', 'container', 'block'],
    contexts: ['editor', 'document', 'selection'],
    commandType: 'wrapNodes',
    createCommand: (input) => ({ type: 'wrapNodes', ...input }),
  }),
  insertTable: defineEditorAction<InsertTableActionInput>({
    id: 'editor.document.insert-table',
    label: 'Insert table',
    description: 'Insert a canonical table with stable IDs for every row and cell',
    keywords: ['table', 'grid', 'insert', 'block'],
    contexts: ['editor', 'document'],
    commandType: 'insertTable',
    createCommand: (input) => ({ type: 'insertTable', ...input }),
  }),
  selectNodes: defineEditorAction<TargetedNodeIdsActionInput>({
    id: 'editor.document.select-nodes',
    label: 'Select blocks',
    description: 'Select top-level document nodes by stable ID',
    keywords: ['select', 'block', 'document'],
    contexts: ['editor', 'document', 'selection'],
    commandType: 'selectNodes',
    createCommand: (input) => ({ type: 'selectNodes', ...input }),
  }),
  clearSelection: defineEditorAction<Record<string, never>>({
    id: 'editor.document.clear-selection',
    label: 'Clear selection',
    description: 'Clear the document block selection',
    keywords: ['clear', 'select', 'document'],
    contexts: ['editor', 'document', 'selection'],
    commandType: 'clearSelection',
    createCommand: () => ({ type: 'clearSelection' }),
  }),
} as const

const legacyActionDefinitions: readonly EditorActionDefinition<never>[] = Object.freeze(
  Object.values(EDITOR_ACTIONS).map((action) => defineEditorAction({
    ...action,
    contexts: ['editor'] as const,
  })),
)

/** One searchable catalog for keyboard, menu, slash, and command-palette consumers. */
export const EDITOR_ACTION_REGISTRY: readonly EditorActionDefinition<never>[] = Object.freeze([
  ...legacyActionDefinitions,
  ...Object.values(DOCUMENT_ACTIONS),
])

function indexActions(actions: readonly EditorActionDefinition<never>[]): ReadonlyMap<string, EditorActionDefinition<never>> {
  const index = new Map<string, EditorActionDefinition<never>>()
  for (const action of actions) {
    if (index.has(action.id)) throw new Error(`Duplicate editor action id: ${action.id}`)
    index.set(action.id, action)
  }
  return index
}

function normalizedSearchText(action: EditorActionDefinition<never>): string {
  return [action.label, action.description, ...action.keywords].join("\n").toLocaleLowerCase()
}

const actionsById = indexActions(EDITOR_ACTION_REGISTRY)
const actionSearchText = new Map(
  EDITOR_ACTION_REGISTRY.map((action) => [action.id, normalizedSearchText(action)]),
)

export function findEditorAction(id: string): EditorActionDefinition<never> | undefined {
  return actionsById.get(id)
}

export function isEditorActionAvailable(
  action: EditorActionDefinition<never>,
  context: EditorActionContext,
): boolean {
  return action.contexts.includes(context)
}

export function searchEditorActions(
  query = '',
  context?: EditorActionContext,
): readonly EditorActionDefinition<never>[] {
  const normalized = query.trim().toLocaleLowerCase()
  return EDITOR_ACTION_REGISTRY.filter((action) => {
    if (context && !isEditorActionAvailable(action, context)) return false
    if (!normalized) return true
    return actionSearchText.get(action.id)?.includes(normalized) === true
  })
}

export function createDocumentCommand<TPayload>(
  action: EditorActionDefinition<TPayload>,
  payload: TPayload,
): DocumentCommand {
  if (!action.createCommand) throw new Error(`Action ${action.id} does not produce a document command`)
  return action.createCommand(payload)
}
