import type { CSSProperties } from 'react'

/** Match the persisted divider variants on the editable and static surfaces. */
export function dividerStyle(element: Record<string, unknown>): CSSProperties {
  const variant = element.variant ?? element.style
  if (['spacer', 'space', 'invisible'].includes(String(variant))) return { border: 0, background: 'transparent', height: '1em', margin: 0 }
  const borderStyle = variant === 'dashed' || variant === 'dotted' ? variant : 'solid'
  return { height: 0, background: 'transparent', border: 0, borderTop: `${variant === 'thick' ? 3 : 1}px ${borderStyle} #cbd5e1` }
}
