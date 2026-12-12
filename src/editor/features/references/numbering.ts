import type { PublishingSettings } from '@/editor/document/schema'
import type { ReferenceNumbering } from '@underleaf/document-core/numbering'
import { referenceNumbering } from '@underleaf/document-export/reference-numbering'
import { structureToken } from '@/editor/document/structure'

type NumberingPublishing = Pick<PublishingSettings, 'headingNumbering' | 'equationNumbering'>

let last: { token: object; heading: unknown; equation: unknown; value: ReferenceNumbering } | undefined

/**
 * Labels for the current document. Slate replaces `editor.children` on every
 * change, so one computation per change is shared by every chip, picker and
 * bibliography; a document without refs or citations never computes it.
 * Typing in a plain paragraph changes no label, so it keeps the last one
 * (`structureToken`).
 */
export function numberingFor(children: unknown, publishing: NumberingPublishing | undefined): ReferenceNumbering {
  const heading = publishing?.headingNumbering
  const equation = publishing?.equationNumbering
  const token = Array.isArray(children) ? structureToken(children) : {}
  if (last && last.token === token && last.heading === heading && last.equation === equation) return last.value
  const value = referenceNumbering(children, publishing)
  last = { token, heading, equation, value }
  return value
}
