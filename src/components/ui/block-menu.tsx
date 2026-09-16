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
} from "@/components/ui/icons"
import {
  AlignTextCenterIcon,
  AlignTextJustifyIcon,
  AlignTextLeftIcon,
  AlignTextRightIcon,
  DecreaseIndentIcon,
  IncreaseIndentIcon,
} from './semantic-icons'
import { KEYS, NodeApi, type TElement } from 'platejs'
import { useEditorRef, usePluginOption } from 'platejs/react'
import { BlockMenuPlugin, BlockSelectionPlugin } from '@platejs/selection/react'
import { toast } from 'sonner'

import {
  canMoveSelectedBlocks,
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

const alignmentActions = [
  { label: 'Align left', value: 'left', icon: AlignTextLeftIcon },
  { label: 'Align center', value: 'center', icon: AlignTextCenterIcon },
  { label: 'Align right', value: 'right', icon: AlignTextRightIcon },
  { label: 'Justify', value: 'justify', icon: AlignTextJustifyIcon },
]

function firstTextLeaf(node: unknown): Record<string, unknown> {
  if (!node || typeof node !== 'object') return {}

  const record = node as Record<string, unknown>
  if (typeof record.text === 'string') return record

  if (Array.isArray(record.children)) {
    for (const child of record.children) {
      const leaf = firstTextLeaf(child)
      if (typeof leaf.text === 'string') return leaf
    }
  }

  return {}
}

function replaceBlockText(
  editor: ReturnType<typeof useEditorRef>,
  target: { id?: string; path: number[] },
  text: string,
): boolean {
  const entry = target.id
    ? editor.api.node<TElement>({
        at: [],
        match: (node) => node.id === target.id,
      })
    : editor.api.node<TElement>(target.path)

  if (!entry) return false

  const [node, path] = entry
  const { text: _previousText, ...marks } = firstTextLeaf(node)
  editor.tf.setNodes(
    { children: [{ ...marks, text }] } as Partial<TElement>,
    { at: path },
  )
  return true
}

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
      data-plate-prevent-unselect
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
  const selectedEntries = React.useMemo(
    () => editor.getApi(BlockSelectionPlugin).blockSelection.getNodes({ sort: true }),
    [editor, openId],
  )
  const [measuredMenuSize, setMeasuredMenuSize] = React.useState({ width: 224, height: 420 })

  React.useLayoutEffect(() => {
    if (!openId || !menuRef.current) return

    const rect = menuRef.current.getBoundingClientRect()
    setMeasuredMenuSize({ width: rect.width, height: rect.height })
  }, [openId, selectedIds.length, setMeasuredMenuSize])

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
        const targets = selectedEntries
          .map(([node, path]) => ({
            id: typeof node.id === 'string' ? node.id : undefined,
            path: [...path],
            text: NodeApi.string(node),
          }))
          .filter((target) => target.text.length > 0)

        if (targets.length > 0) {
          const toastId = toast.loading(
            targets.length === 1
              ? 'Improving writing with AI…'
              : `Improving ${targets.length} blocks with AI…`,
          )
          const results = await Promise.all(targets.map(async (target) => {
            try {
              return { target, result: await requestInlineAi(target.text, { action: 'rewrite' }) }
            } catch (error: unknown) {
              return {
                target,
                error: error instanceof Error ? error.message : 'AI rewrite failed',
              }
            }
          }))

          const successful = results.filter(
            (result): result is { target: (typeof targets)[number]; result: string } =>
              typeof result.result === 'string' && result.result.length > 0,
          )

          editor.tf.withoutNormalizing(() => {
            for (const { target, result } of successful) {
              replaceBlockText(editor, target, result)
            }
          })

          if (successful.length > 0) {
            toast.success(
              successful.length === 1
                ? 'Improved writing'
                : `Improved ${successful.length} blocks`,
              { id: toastId },
            )
          } else {
            const firstError = results.find((result) => 'error' in result)?.error
            toast.error(firstError ?? 'AI rewrite returned no text', { id: toastId })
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
  ]

  const moveActions: MenuAction[] = [
    {
      label: EDITOR_ACTIONS.moveBlockUp.label,
      icon: ArrowUpIcon,
      shortcut: EDITOR_ACTIONS.moveBlockUp.shortcut,
      disabled: !canMoveSelectedBlocks(editor, 'up'),
      onSelect: () =>
        run('move-up', () => moveSelectedBlocks(editor, 'up')),
    },
    {
      label: EDITOR_ACTIONS.moveBlockDown.label,
      icon: ArrowDownIcon,
      shortcut: EDITOR_ACTIONS.moveBlockDown.shortcut,
      disabled: !canMoveSelectedBlocks(editor, 'down'),
      onSelect: () =>
        run('move-down', () => moveSelectedBlocks(editor, 'down')),
    },
  ]

  const formatActions: MenuAction[] = [
    {
      label: 'Indent',
      icon: IncreaseIndentIcon,
      onSelect: () =>
        run('indent', () =>
          editor.getTransforms(BlockSelectionPlugin).blockSelection.setIndent(1),
        ),
    },
    {
      label: 'Outdent',
      icon: DecreaseIndentIcon,
      onSelect: () =>
        run('outdent', () =>
          editor.getTransforms(BlockSelectionPlugin).blockSelection.setIndent(-1),
        ),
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
      data-plate-prevent-unselect
      className="fixed z-50 w-56 origin-top-left rounded-xl border border-border/80 bg-popover p-1.5 text-popover-foreground shadow-xl shadow-black/10 duration-100 motion-reduce:animate-none motion-reduce:transition-none animate-in fade-in-0 zoom-in-95"
      style={{
        left: Math.max(8, Math.min(position.x, window.innerWidth - measuredMenuSize.width - 8)),
        top: Math.max(8, Math.min(position.y, window.innerHeight - measuredMenuSize.height - 8)),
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
          data-plate-prevent-unselect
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
            data-plate-prevent-unselect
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
      <div className="grid grid-cols-2 gap-0.5">
        {formatActions.map((action) => (
          <BlockMenuItem key={action.label} action={action} />
        ))}
        {alignmentActions.map(({ label, value, icon: Icon }) => (
          <button
            key={value}
            type="button"
            role="menuitem"
            tabIndex={-1}
            data-plate-prevent-deselect
            data-plate-prevent-unselect
            onPointerDown={(event) => event.preventDefault()}
            onClick={() =>
              run(`align:${value}`, () =>
                editor.getTransforms(BlockSelectionPlugin).blockSelection.setNodes({ align: value }),
              )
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
