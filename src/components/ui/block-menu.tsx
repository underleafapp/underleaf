'use client'

import * as React from 'react'
import { createPortal } from 'react-dom'

import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  Code2Icon,
  CopyIcon,
  LightbulbIcon,
  MinusIcon,
  MoreHorizontalIcon,
  PilcrowIcon,
  QuoteIcon,
  SparklesIcon,
  Trash2Icon,
  TypeIcon,
  XIcon,
} from 'lucide-react'
import { KEYS, NodeApi } from 'platejs'
import { useEditorRef, usePluginOption } from 'platejs/react'
import { BlockMenuPlugin, BlockSelectionPlugin } from '@platejs/selection/react'
import { toast } from 'sonner'

import {
  moveSelectedBlocks,
  setBlockType,
} from '@/components/editor/transforms'
import { requestInlineAi } from '@/editor/ai/transforms'
import { copyText } from '@/lib/clipboard'
import { cn } from '@/lib/utils'
import { EDITOR_ACTIONS } from '@/editor/action-registry'

type MenuAction = {
  label: string
  icon: React.ComponentType<{ className?: string }>
  shortcut?: string
  disabled?: boolean
  onSelect: () => void
}

const typeActions = [
  { label: 'Text', type: KEYS.p, icon: PilcrowIcon },
  { label: 'Heading 1', type: KEYS.h1, icon: TypeIcon },
  { label: 'Heading 2', type: KEYS.h2, icon: TypeIcon },
  { label: 'Heading 3', type: KEYS.h3, icon: TypeIcon },
  { label: 'Bulleted list', type: KEYS.ul, icon: CheckIcon },
  { label: 'Numbered list', type: KEYS.ol, icon: TypeIcon },
  { label: 'To-do list', type: KEYS.listTodo, icon: CheckIcon },
  { label: 'Quote', type: KEYS.blockquote, icon: QuoteIcon },
  { label: 'Callout', type: KEYS.callout, icon: LightbulbIcon },
  { label: 'Code', type: KEYS.codeBlock, icon: Code2Icon },
  { label: 'Divider', type: KEYS.hr, icon: MinusIcon },
]

function emitBlockAction(action: string, ids: string[]) {
  if (typeof window === 'undefined') return

  window.dispatchEvent(
    new CustomEvent('underleaf:block-action', {
      detail: { action, ids },
    }),
  )
}

function BlockMenuItem({
  action,
  destructive = false,
}: {
  action: MenuAction
  destructive?: boolean
}) {
  const Icon = action.icon

  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      disabled={action.disabled}
      data-plate-prevent-deselect
      onPointerDown={(event) => event.preventDefault()}
      onClick={action.onSelect}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] outline-none transition-colors',
        'hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground',
        'disabled:pointer-events-none disabled:opacity-45',
        destructive && 'text-destructive hover:bg-destructive/10 hover:text-destructive',
      )}
    >
      <Icon className="size-4 shrink-0 opacity-75" />
      <span className="min-w-0 flex-1 truncate">{action.label}</span>
      {action.shortcut && (
        <span className="ml-3 text-[11px] text-muted-foreground">
          {action.shortcut}
        </span>
      )}
    </button>
  )
}

function MenuDivider() {
  return <div role="separator" className="my-1 h-px bg-border/70" />
}

export function BlockMenu() {
  const editor = useEditorRef()
  const openId = usePluginOption(BlockMenuPlugin, 'openId')
  const position = usePluginOption(BlockMenuPlugin, 'position')
  const menuRef = React.useRef<HTMLDivElement>(null)
  const returnFocusRef = React.useRef<HTMLElement | null>(null)

  const close = React.useCallback(() => {
    editor.getApi(BlockMenuPlugin).blockMenu.hide()
  }, [editor])

  const selectedIds = React.useMemo(
    () =>
      editor
        .getApi(BlockSelectionPlugin)
        .blockSelection.getNodes({ sort: true })
        .map(([node]) => node.id)
        .filter((id): id is string => typeof id === 'string'),
    [editor, openId],
  )

  React.useEffect(() => {
    if (!openId) return

    returnFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    const focusableItems = () => Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
    )
    window.requestAnimationFrame(() => focusableItems()[0]?.focus())

    const handlePointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) close()
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
        return
      }
      const items = focusableItems()
      const activeIndex = items.indexOf(document.activeElement as HTMLElement)
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const direction = event.key === 'ArrowDown' ? 1 : -1
        items[(activeIndex + direction + items.length) % items.length]?.focus()
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault()
        items[event.key === 'Home' ? 0 : items.length - 1]?.focus()
      } else if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const match = items.find((item) => item.textContent?.trim().toLowerCase().startsWith(event.key.toLowerCase()))
        if (match) {
          event.preventDefault()
          match.focus()
        }
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
      if (returnFocusRef.current?.isConnected) {
        returnFocusRef.current.focus()
      }
      returnFocusRef.current = null
    }
  }, [close, openId])

  if (!openId || typeof document === 'undefined') return null

  const run = (action: string, callback: () => void) => {
    callback()
    emitBlockAction(action, selectedIds)
    close()
  }

  const primaryActions: MenuAction[] = [
    {
      label: 'Improve with AI',
      icon: SparklesIcon,
      onSelect: async () => {
        const nodes = editor
          .getApi(BlockSelectionPlugin)
          .blockSelection.getNodes({ sort: true })
        if (nodes.length > 0) {
          const [node, path] = nodes[0]
          const text = NodeApi.string(node)
          if (text) {
            const toastId = toast.loading('Improving writing with AI…')
            try {
              const res = await requestInlineAi(text, { action: 'rewrite' })
              if (res) {
                editor.tf.withoutNormalizing(() => {
                  editor.tf.removeNodes({ at: path })
                  editor.tf.insertNodes(
                    {
                      id: (node as any).id ?? crypto.randomUUID(),
                      type: (node as any).type ?? 'p',
                      children: [{ text: res }],
                    },
                    { at: path },
                  )
                })
                toast.success('Improved writing', { id: toastId })
              }
            } catch (err: unknown) {
              toast.error(
                err instanceof Error ? err.message : 'AI rewrite failed',
                { id: toastId },
              )
            }
          }
        }
        emitBlockAction('ask-ai', selectedIds)
        close()
      },
    },
    {
      label: EDITOR_ACTIONS.duplicateBlocks.label,
      icon: CopyIcon,
      shortcut: EDITOR_ACTIONS.duplicateBlocks.shortcut,
      onSelect: () =>
        run('duplicate', () =>
          editor.getTransforms(BlockSelectionPlugin).blockSelection.duplicate(),
        ),
    },
    {
      label: 'Copy link',
      icon: CopyIcon,
      onSelect: () => {
        const id = selectedIds[0]
        if (id && typeof navigator !== 'undefined' && navigator.clipboard) {
          void copyText(
            `${window.location.href.split('#')[0]}#block-${id}`,
          )
        }
        emitBlockAction('copy-link', selectedIds)
        close()
      },
    },
    {
      label: EDITOR_ACTIONS.editBlockMarkdown.label,
      icon: Code2Icon,
      disabled: selectedIds.length !== 1,
      onSelect: () => {
        if (selectedIds.length === 1 && typeof window !== 'undefined') {
          emitBlockAction('source', selectedIds)
          window.dispatchEvent(
            new CustomEvent('underleaf:open-block-source', {
              detail: { id: selectedIds[0] },
            }),
          )
        }
        close()
      },
    },
  ]

  const moveActions: MenuAction[] = [
    {
      label: EDITOR_ACTIONS.moveBlockUp.label,
      icon: ArrowUpIcon,
      shortcut: EDITOR_ACTIONS.moveBlockUp.shortcut,
      onSelect: () =>
        run('move-up', () => moveSelectedBlocks(editor, 'up')),
    },
    {
      label: EDITOR_ACTIONS.moveBlockDown.label,
      icon: ArrowDownIcon,
      shortcut: EDITOR_ACTIONS.moveBlockDown.shortcut,
      onSelect: () =>
        run('move-down', () => moveSelectedBlocks(editor, 'down')),
    },
  ]

  const deleteAction: MenuAction = {
    label: 'Delete',
    icon: Trash2Icon,
    shortcut: '⌫',
    onSelect: () =>
      run('delete', () =>
        editor.getTransforms(BlockSelectionPlugin).blockSelection.removeNodes(),
      ),
  }

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Block actions"
      data-testid="block-menu"
      data-plate-prevent-deselect
      className="fixed z-50 w-56 origin-top-left rounded-xl border border-border/80 bg-popover p-1.5 text-popover-foreground shadow-xl shadow-black/10 duration-100 motion-reduce:animate-none motion-reduce:transition-none animate-in fade-in-0 zoom-in-95"
      style={{
        left: Math.max(8, Math.min(position.x, window.innerWidth - 232)),
        top: Math.max(8, Math.min(position.y, window.innerHeight - 420)),
      }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
        <span>
          {selectedIds.length} block{selectedIds.length === 1 ? '' : 's'}
        </span>
        <button
          type="button"
          aria-label="Close block menu"
          data-plate-prevent-deselect
          onPointerDown={(event) => event.preventDefault()}
          onClick={close}
          className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <XIcon className="size-3.5" />
        </button>
      </div>

      <div className="rounded-lg bg-muted/35 p-0.5">
        {primaryActions.map((action) => (
          <BlockMenuItem key={action.label} action={action} />
        ))}
      </div>

      <MenuDivider />

      <div className="px-2 pb-1 pt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
        Turn into
      </div>
      <div className="grid grid-cols-2 gap-0.5">
        {typeActions.map(({ label, type, icon: Icon }) => (
          <button
            key={type}
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-plate-prevent-deselect
            onPointerDown={(event) => event.preventDefault()}
            onClick={() =>
              run(`turn-into:${type}`, () => setBlockType(editor, type))
            }
            className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none"
          >
            <Icon className="size-3.5 shrink-0 opacity-70" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      <MenuDivider />
      {moveActions.map((action) => (
        <BlockMenuItem key={action.label} action={action} />
      ))}

      <MenuDivider />
      <BlockMenuItem action={deleteAction} destructive />
      <div className="flex items-center gap-1.5 px-2 pb-0.5 pt-1.5 text-[10px] text-muted-foreground/70">
        <MoreHorizontalIcon className="size-3" />
        <span>Drag the handle to move blocks</span>
      </div>
    </div>,
    document.body,
  )
}
