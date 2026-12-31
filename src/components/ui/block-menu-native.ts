import { CALLOUT_VARIANT_OPTIONS, type CalloutVariant } from '@underleaf/document-export/callout-colors'
import { MERMAID_THEME_OPTIONS, type MermaidTheme } from '@/lib/mermaid'
import { shortcutAccelerator, type NativeMenuEntry } from '@/lib/native-ui'

import { KEYS } from 'platejs'
import type * as React from 'react'

import { CheckIcon, Code2Icon, LightbulbIcon, MinusIcon, PilcrowIcon, QuoteIcon, TypeIcon } from '@/components/ui/icons'

import { AlignTextCenterIcon, AlignTextJustifyIcon, AlignTextLeftIcon, AlignTextRightIcon } from './semantic-icons'

export type MenuAction = {
  label: string
  icon: React.ComponentType<{ className?: string }>
  shortcut?: string
  disabled?: boolean
  onSelect: () => void
}

export const typeActions = [
  { label: 'Text', type: KEYS.p, icon: PilcrowIcon },
  { label: 'Heading 1', type: KEYS.h1, icon: TypeIcon },
  { label: 'Heading 2', type: KEYS.h2, icon: TypeIcon },
  { label: 'Heading 3', type: KEYS.h3, icon: TypeIcon },
  { label: 'Bulleted list', type: KEYS.ul, icon: CheckIcon },
  { label: 'Numbered list', type: KEYS.ol, icon: TypeIcon },
  { label: 'Quote', type: KEYS.blockquote, icon: QuoteIcon },
  { label: 'Callout', type: KEYS.callout, icon: LightbulbIcon },
  { label: 'Code', type: KEYS.codeBlock, icon: Code2Icon },
  { label: 'Divider', type: KEYS.hr, icon: MinusIcon },
]

export const alignmentActions = [
  { label: 'Align left', value: 'left', icon: AlignTextLeftIcon },
  { label: 'Align center', value: 'center', icon: AlignTextCenterIcon },
  { label: 'Align right', value: 'right', icon: AlignTextRightIcon },
  { label: 'Justify', value: 'justify', icon: AlignTextJustifyIcon },
]

/** The block menu's rows as a system menu (the app): the same actions as the page menu in `block-menu.tsx`. */
export function nativeBlockMenu(options: {
  rows: { primary: MenuAction[]; format: MenuAction[]; move: MenuAction[]; remove: MenuAction }
  turnInto(type: string): void
  align(value: string): void
  callouts: { isSelected(id: CalloutVariant): boolean; apply(id: CalloutVariant): void; custom(): void } | null
  diagrams: { isSelected(id: MermaidTheme): boolean; apply(id: MermaidTheme): void } | null
}): NativeMenuEntry[] {
  const { rows, callouts, diagrams } = options
  const row = (action: MenuAction): NativeMenuEntry => ({
    label: action.label,
    disabled: action.disabled,
    accelerator: shortcutAccelerator(action.shortcut === '⌫' ? undefined : action.shortcut),
    run: action.onSelect,
  })
  const entries: NativeMenuEntry[] = [
    ...rows.primary.map(row),
    { separator: true },
    { label: 'Turn into', items: typeActions.map(({ label, type }) => ({ label, run: () => options.turnInto(type) })) },
  ]
  if (callouts) {
    entries.push({
      label: 'Callout color',
      items: [
        ...CALLOUT_VARIANT_OPTIONS.map(({ id, label }) => ({ label, checked: callouts.isSelected(id), run: () => callouts.apply(id) })),
        { separator: true },
        { label: 'Custom color…', run: callouts.custom },
      ],
    })
  }
  if (diagrams) {
    entries.push({
      label: 'Diagram theme',
      items: MERMAID_THEME_OPTIONS.map(({ id, label }) => ({ label, checked: diagrams.isSelected(id), run: () => diagrams.apply(id) })),
    })
  }
  entries.push(
    { separator: true },
    ...rows.format.map(row),
    { label: 'Alignment', items: alignmentActions.map(({ label, value }) => ({ label, run: () => options.align(value) })) },
    { separator: true },
    ...rows.move.map(row),
    { separator: true },
    row(rows.remove),
  )
  return entries
}

/** Opens the system color picker of a hidden color field, set to `value` first. */
export function openColorPicker(input: HTMLInputElement | null, value: string) {
  if (!input) return
  input.value = value
  try {
    input.showPicker()
  } catch {
    input.click()
  }
}
