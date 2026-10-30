import type { PublishingSettings } from '@/editor/document/schema'
import type { ReferenceNumbering } from '@underleaf/document-core/numbering'
import { referenceNumbering } from '@underleaf/document-export/typst/reference-numbering'

type NumberingPublishing = Pick<PublishingSettings, 'headingNumbering' | 'equationNumbering'>

let last: { children: unknown; heading: unknown; equation: unknown; value: ReferenceNumbering } | undefined

/**
 * Labels for the current document. Slate replaces `editor.children` on every
 * change, so one computation per change is shared by every chip, picker and
 * bibliography; a document without refs or citations never computes it.
 */
export function numberingFor(children: unknown, publishing: NumberingPublishing | undefined): ReferenceNumbering {
  const heading = publishing?.headingNumbering
  const equation = publishing?.equationNumbering
  if (last && last.children === children && last.heading === heading && last.equation === equation) return last.value
  const value = referenceNumbering(children, publishing)
  last = { children, heading, equation, value }
  return value
}
