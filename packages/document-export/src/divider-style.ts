import type { CSSProperties } from 'react'

export type DividerVariant = 'solid' | 'dashed' | 'dotted' | 'double' | 'thick' | 'space'
export type DividerColor = 'rule' | 'ink' | 'accent'
export type DividerWidth = 'full' | 'short'

export const DIVIDER_VARIANTS: readonly { value: DividerVariant; label: string }[] = [
  { value: 'solid', label: 'Line' },
  { value: 'thick', label: 'Thick line' },
  { value: 'double', label: 'Double line' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
  { value: 'space', label: 'Blank space' },
]
export const DIVIDER_COLORS: readonly { value: DividerColor; label: string }[] = [
  { value: 'rule', label: 'Light' },
  { value: 'ink', label: 'Text' },
  { value: 'accent', label: 'Accent' },
]
export const DIVIDER_WIDTHS: readonly { value: DividerWidth; label: string }[] = [
  { value: 'full', label: 'Full width' },
  { value: 'short', label: 'Short' },
]

const VARIANTS = new Set<string>(DIVIDER_VARIANTS.map((option) => option.value))

/** The divider's line, reading older names (`style`, `spacer`, `invisible`) too. */
export function dividerVariant(element: Record<string, unknown>): DividerVariant {
  const variant = String(element.variant ?? element.style ?? '')
  if (variant === 'spacer' || variant === 'invisible') return 'space'
  return VARIANTS.has(variant) ? (variant as DividerVariant) : 'solid'
}

export function dividerColor(element: Record<string, unknown>): DividerColor {
  return element.color === 'ink' || element.color === 'accent' ? element.color : 'rule'
}

export function dividerWidth(element: Record<string, unknown>): DividerWidth {
  return element.width === 'short' ? 'short' : 'full'
}

const COLOR: Record<DividerColor, string> = {
  rule: 'var(--ul-rule, #cbd5e1)',
  ink: 'var(--ul-rule-strong, var(--ul-ink, #1f2937))',
  accent: 'var(--ul-accent, #2563eb)',
}

/** Match the persisted divider settings on the editable and static surfaces. */
export function dividerStyle(element: Record<string, unknown>): CSSProperties {
  const variant = dividerVariant(element)
  if (variant === 'space') return { border: 0, background: 'transparent', height: '1em', margin: 0 }
  const line = variant === 'thick' ? '2.25pt solid' : variant === 'double' ? '3pt double' : variant === 'dotted' ? '1.5pt dotted' : `0.75pt ${variant}`
  const short = dividerWidth(element) === 'short'
  return {
    height: 0,
    background: 'transparent',
    border: 0,
    borderTop: `${line} ${COLOR[dividerColor(element)]}`,
    ...(short ? { width: '30%', marginLeft: 'auto', marginRight: 'auto' } : {}),
  }
}
