'use client'

import * as React from 'react'
import { createPortal } from 'react-dom'
import { PaletteIcon } from '@phosphor-icons/react'

import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  CopyIcon,
  MoreHorizontalIcon,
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
import { hasNativeMenus, showNativeMenu } from '@/lib/native-ui'
import { alignmentActions, nativeBlockMenu, openColorPicker, typeActions, type MenuAction } from './block-menu-native'

function idsOf(entries: Array<[object, unknown]>): string[] {
  return entries.map(([node]) => (node as { id?: unknown }).id).filter((id): id is string => typeof id === 'string')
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
    <DropdownMenuItem
      disabled={action.disabled}
      data-plate-prevent-deselect
      data-plate-prevent-unselect
      onClick={action.onSelect}
      variant={destructive ? 'destructive' : 'default'}
      className={cn(
        'gap-2 px-2 py-1.5 text-ui',
        destructive && 'focus:bg-destructive/10 focus:text-destructive',
      )}
    >
      <Icon className="size-4 shrink-0 opacity-75" />
      <span className="min-w-0 flex-1 truncate">{action.label}</span>
      {action.shortcut && (
        <span className="ml-3 text-2xs text-muted-foreground">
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
    if (!isOpen) return [] // a closed menu needs no ids; walking every block ran on each keystroke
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
  }, [editor, isOpen, openId, selectedIdsOption])

  const blocksOfType = (type: string, ids: string[]) => {
    const wanted = new Set(ids)
    if (wanted.size === 0) return []
    return Array.from(editor.api.nodes({
      at: [],
      match: (node) => node.type === type && typeof node.id === 'string' && wanted.has(node.id),
      mode: 'all',
    }))
  }
  const selectedCalloutEntries = React.useMemo(() => blocksOfType(KEYS.callout, selectedIds), [editor, selectedIds])
  const selectedMermaidEntries = React.useMemo(() => blocksOfType('mermaid', selectedIds), [editor, selectedIds])

  const firstSelectedCallout = selectedCalloutEntries[0]?.[0]
  const firstCalloutVariant = normalizeCalloutVariant(firstSelectedCallout?.variant)
  const firstCalloutBackground = firstSelectedCallout?.backgroundColor
  const calloutColorInputValue = typeof firstCalloutBackground === 'string' && /^#[\da-f]{6}$/i.test(firstCalloutBackground)
    ? firstCalloutBackground
    : CALLOUT_VARIANTS[firstCalloutVariant].fill

  const applyCalloutVariant = (variant: CalloutVariant) => {
    const entries = blocksOfType(KEYS.callout, selectedIds)
    for (const [, path] of entries) {
      editor.tf.setNodes({ variant }, { at: path })
      editor.tf.unsetNodes('backgroundColor', { at: path })
    }

    emitBlockAction(`callout-color:${variant}`, idsOf(entries))
    close()
  }

  const applyCustomCalloutColor = (backgroundColor: string, forIds: string[] = selectedIds) => {
    const entries = blocksOfType(KEYS.callout, forIds)
    for (const [, path] of entries) {
      editor.tf.setNodes({ backgroundColor }, { at: path })
    }

    emitBlockAction('callout-color:custom', idsOf(entries))
    close()
  }

  const applyMermaidTheme = (theme: MermaidTheme) => {
    const entries = blocksOfType('mermaid', selectedIds)
    for (const [, path] of entries) {
      editor.tf.setNodes({ theme }, { at: path })
    }

    emitBlockAction(`mermaid-theme:${theme}`, idsOf(entries))
    close()
  }

  const run = (action: string, callback: () => void) => {
    callback()
    emitBlockAction(action, selectedIds)
    close()
  }

  const primaryActions: MenuAction[] = [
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
      disabled: isOpen && !canMoveSelectedBlocks(editor, 'up'),
      onSelect: () =>
        run('move-up', () => moveSelectedBlocks(editor, 'up')),
    },
    {
      label: EDITOR_ACTIONS.moveBlockDown.label,
      icon: ArrowDownIcon,
      shortcut: EDITOR_ACTIONS.moveBlockDown.shortcut,
      disabled: isOpen && !canMoveSelectedBlocks(editor, 'down'),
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

  // In the app the same actions open as a system menu; the page menu stays for the website.
  const native = hasNativeMenus()
  const calloutColorRef = React.useRef<HTMLInputElement>(null)
  const calloutColorIdsRef = React.useRef<string[]>([])
  const buildNativeMenu = () => nativeBlockMenu({
    rows: { primary: primaryActions, format: formatActions, move: moveActions, remove: deleteAction },
    turnInto: (type) => run(`turn-into:${type}`, () => setBlockType(editor, type)),
    align: (value) => run(`align:${value}`, () =>
      editor.getTransforms(BlockSelectionPlugin).blockSelection.setNodes({ align: value }),
    ),
    callouts: selectedCalloutEntries.length === 0 ? null : {
      isSelected: (id) => selectedCalloutEntries.every(([node]) =>
        normalizeCalloutVariant(node.variant) === id &&
        !(typeof node.backgroundColor === 'string' && node.backgroundColor.trim()),
      ),
      apply: applyCalloutVariant,
      custom: () => {
        calloutColorIdsRef.current = selectedIds
        openColorPicker(calloutColorRef.current, calloutColorInputValue)
      },
    },
    diagrams: selectedMermaidEntries.length === 0 ? null : {
      isSelected: (id) => selectedMermaidEntries.every(([node]) => (node.theme || 'default') === id),
      apply: applyMermaidTheme,
    },
  })

  React.useEffect(() => {
    if (!native || !isOpen) return
    // Built from this render's selection; the plugin's menu state closes at once,
    // since Linux never reports a dismissed menu and the next right-click must open one.
    const entries = buildNativeMenu()
    close()
    void showNativeMenu(entries, position)
  }, [native, isOpen, position, close])

  if (native) {
    return (
      <input
        ref={calloutColorRef}
        type="color"
        aria-hidden="true"
        tabIndex={-1}
        defaultValue="#000000"
        onChange={(event) => applyCustomCalloutColor(event.currentTarget.value, calloutColorIdsRef.current)}
        className="pointer-events-none fixed -left-[10000px] size-px opacity-0"
      />
    )
  }

  return (
    <DropdownMenu
      open={isOpen}
      modal={false}
      onOpenChange={(open) => {
        if (!open && isOpen) close()
      }}
    >
      {/* In the body, not in the page: the page is scaled with a transform, which would move a fixed box inside it. */}
      {typeof document !== 'undefined' && createPortal(<DropdownMenuTrigger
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
      />, document.body)}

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
          <DropdownMenuLabel className="px-2 pb-1 pt-1 text-2xs font-semibold uppercase tracking-[0.16em]">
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
            className="gap-2 px-2 py-1.5 text-ui"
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
                className="gap-2 px-2 py-1.5 text-ui"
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
                className="gap-2 px-2 py-1.5 text-ui"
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
                      className="gap-2 px-2 py-1.5 text-ui"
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
                className="gap-2 px-2 py-1.5 text-ui"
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
                      className="gap-2 px-2 py-1.5 text-ui"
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
        <div className="flex items-center gap-1.5 px-2 pb-0.5 pt-1.5 text-2xs text-muted-foreground/70">
          <MoreHorizontalIcon className="size-3" />
          <span>Drag the handle to move blocks</span>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
