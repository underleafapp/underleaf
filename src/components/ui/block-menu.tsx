'use client'

import * as React from 'react'
import { PaletteIcon } from '@phosphor-icons/react'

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
} from "@/components/ui/icons"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  AlignTextCenterIcon,
  AlignTextJustifyIcon,
  AlignTextLeftIcon,
  AlignTextRightIcon,
  DecreaseIndentIcon,
  IncreaseIndentIcon,
} from './semantic-icons'
import { KEYS } from 'platejs'
import { useEditorRef, usePluginOption } from 'platejs/react'
import { BlockMenuPlugin, BlockSelectionPlugin } from '@platejs/selection/react'

import {
  canMoveSelectedBlocks,
  moveSelectedBlocks,
  setBlockType,
} from '@/components/editor/transforms'
import { copyText } from '@/lib/clipboard'
import {
  CALLOUT_VARIANTS,
  CALLOUT_VARIANT_OPTIONS,
  normalizeCalloutVariant,
  type CalloutVariant,
} from '@/lib/callout-colors'
import { MERMAID_THEME_OPTIONS, type MermaidTheme } from '@/lib/mermaid'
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

function emitBlockAction(action: string, ids: string[]) {
  if (typeof window === 'undefined') return

  window.dispatchEvent(
    new CustomEvent('underleaf:block-action', {
      detail: { action, ids },
    }),
  )
}

function emitAskAgent(ids: string[], anchor?: { left: number; top: number; right: number; bottom: number }) {
  if (typeof window === 'undefined') return

  window.dispatchEvent(
    new CustomEvent('underleaf:ask-agent', {
      detail: { blockIds: ids, anchor },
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
    <DropdownMenuItem
      disabled={action.disabled}
      data-plate-prevent-deselect
      data-plate-prevent-unselect
      onClick={action.onSelect}
      variant={destructive ? 'destructive' : 'default'}
      className={cn(
        'gap-2 px-2 py-1.5 text-[13px]',
        destructive && 'focus:bg-destructive/10 focus:text-destructive',
      )}
    >
      <Icon className="size-4 shrink-0 opacity-75" />
      <span className="min-w-0 flex-1 truncate">{action.label}</span>
      {action.shortcut && (
        <span className="ml-3 text-[11px] text-muted-foreground">
          {action.shortcut}
        </span>
      )}
    </DropdownMenuItem>
  )
}

export function BlockMenu() {
  const editor = useEditorRef()
  const openId = usePluginOption(BlockMenuPlugin, 'openId')
  const position = usePluginOption(BlockMenuPlugin, 'position')
  const selectedIdsOption = usePluginOption(BlockSelectionPlugin, 'selectedIds')
  const menuRef = React.useRef<HTMLDivElement>(null)
  const returnFocusRef = React.useRef<HTMLElement | null>(null)
  const wasOpenRef = React.useRef(false)
  const isOpen = Boolean(openId)

  // Capture the editor control that opened the menu before the menu primitive
  // moves focus into its first item.
  if (isOpen && !wasOpenRef.current && typeof document !== 'undefined') {
    returnFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
  }
  wasOpenRef.current = isOpen

  const close = React.useCallback(() => {
    editor.getApi(BlockMenuPlugin).blockMenu.hide()
  }, [editor])

  const selectedIds = React.useMemo(() => {
    const ids = editor
      .getApi(BlockSelectionPlugin)
      .blockSelection.getNodes({ sort: true })
      .map(([node]) => node.id)
      .filter((id): id is string => typeof id === 'string')

    // The drag handle opens the menu immediately after selecting its block.
    // If the selection update has not reached the editor API yet, openId is
    // still the concrete block id and is a safe fallback for menu actions.
    if (ids.length === 0 && openId && openId !== 'context') return [openId]
    return ids
  }, [editor, openId, selectedIdsOption])

  const selectedCalloutEntries = React.useMemo(() => {
    const ids = new Set(selectedIds)
    if (ids.size === 0) return []

    return Array.from(editor.api.nodes({
      at: [],
      match: (node) => node.type === KEYS.callout && typeof node.id === 'string' && ids.has(node.id),
      mode: 'all',
    }))
  }, [editor, selectedIds])

  const selectedMermaidEntries = React.useMemo(() => {
    const ids = new Set(selectedIds)
    if (ids.size === 0) return []

    return Array.from(editor.api.nodes({
      at: [],
      match: (node) => node.type === 'mermaid' && typeof node.id === 'string' && ids.has(node.id),
      mode: 'all',
    }))
  }, [editor, selectedIds])

  const firstSelectedCallout = selectedCalloutEntries[0]?.[0]
  const firstCalloutVariant = normalizeCalloutVariant(firstSelectedCallout?.variant)
  const firstCalloutBackground = firstSelectedCallout?.backgroundColor
  const calloutColorInputValue = typeof firstCalloutBackground === 'string' && /^#[\da-f]{6}$/i.test(firstCalloutBackground)
    ? firstCalloutBackground
    : CALLOUT_VARIANTS[firstCalloutVariant].fill

  const applyCalloutVariant = (variant: CalloutVariant) => {
    const ids = new Set(selectedIds)
    const entries = Array.from(editor.api.nodes({
      at: [],
      match: (node) => node.type === KEYS.callout && typeof node.id === 'string' && ids.has(node.id),
      mode: 'all',
    }))

    for (const [, path] of entries) {
      editor.tf.setNodes({ variant }, { at: path })
      editor.tf.unsetNodes('backgroundColor', { at: path })
    }

    emitBlockAction(`callout-color:${variant}`, entries.map(([node]) => node.id).filter((id): id is string => typeof id === 'string'))
    close()
  }

  const applyCustomCalloutColor = (backgroundColor: string) => {
    const ids = new Set(selectedIds)
    const entries = Array.from(editor.api.nodes({
      at: [],
      match: (node) => node.type === KEYS.callout && typeof node.id === 'string' && ids.has(node.id),
      mode: 'all',
    }))

    for (const [, path] of entries) {
      editor.tf.setNodes({ backgroundColor }, { at: path })
    }

    emitBlockAction('callout-color:custom', entries.map(([node]) => node.id).filter((id): id is string => typeof id === 'string'))
    close()
  }

  const applyMermaidTheme = (theme: MermaidTheme) => {
    const ids = new Set(selectedIds)
    const entries = Array.from(editor.api.nodes({
      at: [],
      match: (node) => node.type === 'mermaid' && typeof node.id === 'string' && ids.has(node.id),
      mode: 'all',
    }))

    for (const [, path] of entries) {
      editor.tf.setNodes({ theme }, { at: path })
    }

    emitBlockAction(`mermaid-theme:${theme}`, entries.map(([node]) => node.id).filter((id): id is string => typeof id === 'string'))
    close()
  }

  const run = (action: string, callback: () => void) => {
    callback()
    emitBlockAction(action, selectedIds)
    close()
  }

  const primaryActions: MenuAction[] = [
    {
      label: 'Ask agent',
      icon: SparklesIcon,
      onSelect: () => {
        emitBlockAction('ask-agent', selectedIds)
        const menuRect = menuRef.current?.getBoundingClientRect()
        emitAskAgent(selectedIds, menuRect && {
          left: menuRect.left,
          top: menuRect.top,
          right: menuRect.right,
          bottom: menuRect.bottom,
        })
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

  return (
    <DropdownMenu
      open={isOpen}
      modal={false}
      onOpenChange={(open) => {
        if (!open && isOpen) close()
      }}
    >
      <DropdownMenuTrigger
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        data-plate-prevent-deselect
        data-plate-prevent-unselect
        className="pointer-events-none fixed size-px overflow-hidden opacity-0"
        style={{
          left: isOpen ? position.x : -10000,
          top: isOpen ? position.y : -10000,
        }}
      />

      <DropdownMenuContent
        ref={menuRef}
        aria-label="Block actions"
        finalFocus={() => {
          const target = returnFocusRef.current
          returnFocusRef.current = null
          return target ?? false
        }}
        data-testid="block-menu"
        data-plate-prevent-deselect
        data-plate-prevent-unselect
        className="w-56 min-w-56 p-1.5"
        align="start"
        side="bottom"
        sideOffset={2}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="px-2 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-[0.16em]">
            {selectedIds.length} block{selectedIds.length === 1 ? '' : 's'}
          </DropdownMenuLabel>
          <div className="rounded-lg bg-muted/35 p-0.5">
            {primaryActions.map((action) => (
              <BlockMenuItem key={action.label} action={action} />
            ))}
          </div>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <DropdownMenuSub>
          <DropdownMenuSubTrigger
            data-plate-prevent-deselect
            data-plate-prevent-unselect
            className="gap-2 px-2 py-1.5 text-[13px]"
          >
            <TypeIcon className="size-4 shrink-0 text-muted-foreground" />
            <span>Turn into</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-56 min-w-56 max-h-80 overflow-y-auto p-1.5">
            {typeActions.map(({ label, type, icon: Icon }) => (
              <DropdownMenuItem
                key={type}
                data-plate-prevent-deselect
                data-plate-prevent-unselect
                onClick={() =>
                  run(`turn-into:${type}`, () => setBlockType(editor, type))
                }
                className="gap-2 px-2 py-1.5 text-[13px]"
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <span>{label}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>

        {selectedCalloutEntries.length > 0 && (
          <>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger
                data-plate-prevent-deselect
                data-plate-prevent-unselect
                className="gap-2 px-2 py-1.5 text-[13px]"
              >
                <PaletteIcon className="size-4 shrink-0 text-muted-foreground" />
                <span>Callout color</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-48 min-w-48 p-1.5">
                {CALLOUT_VARIANT_OPTIONS.map(({ id, label }) => {
                  const palette = CALLOUT_VARIANTS[id]
                  const isSelected = selectedCalloutEntries.every(([node]) =>
                    normalizeCalloutVariant(node.variant) === id &&
                    !(typeof node.backgroundColor === 'string' && node.backgroundColor.trim()),
                  )

                  return (
                    <DropdownMenuItem
                      key={id}
                      data-plate-prevent-deselect
                      data-plate-prevent-unselect
                      onClick={() => applyCalloutVariant(id)}
                      className="gap-2 px-2 py-1.5 text-[13px]"
                    >
                      <span
                        aria-hidden="true"
                        className="size-4 shrink-0 rounded-sm border"
                        style={{ backgroundColor: palette.fill, borderColor: palette.accent }}
                      />
                      <span className="flex-1">{label}</span>
                      {isSelected && <CheckIcon className="size-3.5" />}
                    </DropdownMenuItem>
                  )
                })}
                <div className="mt-1 flex items-center justify-between border-t border-border/60 px-2 pt-2 text-xs">
                  <label htmlFor="block-menu-callout-color" className="cursor-pointer">Custom color</label>
                  <input
                    id="block-menu-callout-color"
                    type="color"
                    aria-label="Custom callout background"
                    value={calloutColorInputValue}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => applyCustomCalloutColor(event.currentTarget.value)}
                    className="size-6 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                </div>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
          </>
        )}

        {selectedMermaidEntries.length > 0 && (
          <>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger
                data-plate-prevent-deselect
                data-plate-prevent-unselect
                className="gap-2 px-2 py-1.5 text-[13px]"
              >
                <PaletteIcon className="size-4 shrink-0 text-muted-foreground" />
                <span>Diagram theme</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-48 min-w-48 p-1.5">
                {MERMAID_THEME_OPTIONS.map(({ id, label }) => {
                  const isSelected = selectedMermaidEntries.every(([node]) => (node.theme || 'default') === id)

                  return (
                    <DropdownMenuItem
                      key={id}
                      data-plate-prevent-deselect
                      data-plate-prevent-unselect
                      onClick={() => applyMermaidTheme(id)}
                      className="gap-2 px-2 py-1.5 text-[13px]"
                    >
                      <span className="flex-1">{label}</span>
                      {isSelected && <CheckIcon className="size-3.5" />}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
          </>
        )}

        {selectedCalloutEntries.length === 0 && selectedMermaidEntries.length === 0 && <DropdownMenuSeparator />}
        <div className="grid grid-cols-2 gap-0.5">
          {formatActions.map((action) => (
            <BlockMenuItem key={action.label} action={action} />
          ))}
          {alignmentActions.map(({ label, value, icon: Icon }) => (
            <DropdownMenuItem
              key={value}
              data-plate-prevent-deselect
              data-plate-prevent-unselect
              onClick={() =>
                run(`align:${value}`, () =>
                  editor.getTransforms(BlockSelectionPlugin).blockSelection.setNodes({ align: value }),
                )
              }
              className="gap-1.5 px-2 py-1.5 text-xs"
            >
              <Icon className="size-3.5 shrink-0 opacity-70" />
              <span className="truncate">{label}</span>
            </DropdownMenuItem>
          ))}
        </div>

        <DropdownMenuSeparator />
        {moveActions.map((action) => (
          <BlockMenuItem key={action.label} action={action} />
        ))}

        <DropdownMenuSeparator />
        <BlockMenuItem action={deleteAction} destructive />
        <div className="flex items-center gap-1.5 px-2 pb-0.5 pt-1.5 text-[10px] text-muted-foreground/70">
          <MoreHorizontalIcon className="size-3" />
          <span>Drag the handle to move blocks</span>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
