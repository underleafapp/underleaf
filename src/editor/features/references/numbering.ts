import type { PublishingSettings } from '@underleaf/document-core/schema'
import type { ReferenceNumbering } from '@underleaf/document-core/numbering'
import { getCitationStyle, loadCitationStyle, type CitationFormatter } from '@underleaf/document-core/citation-format'
import type { CitationStyle } from '@underleaf/document-core/references'
import { referenceNumbering } from '@underleaf/document-export/reference-numbering'
import { structureToken } from '@/editor/document/structure'
import { useEffect, useState } from 'react'

type NumberingPublishing = Pick<PublishingSettings, 'headingNumbering' | 'equationNumbering'>

let last: { token: object; heading: unknown; equation: unknown; values: Map<CitationFormatter | undefined, ReferenceNumbering> } | undefined

/**
 * Labels for the current document. Slate replaces `editor.children` on every
 * change, so one computation per change is shared by every chip, picker and
 * bibliography; a document without refs or citations never computes it.
 * Typing in a plain paragraph changes no label, so it keeps the last one
 * (`structureToken`).
 */
export function numberingFor(children: unknown, publishing: NumberingPublishing | undefined, format?: CitationFormatter): ReferenceNumbering {
  const heading = publishing?.headingNumbering
  const equation = publishing?.equationNumbering
  const token = Array.isArray(children) ? structureToken(children) : {}
  if (!last || last.token !== token || last.heading !== heading || last.equation !== equation) {
    last = { token, heading, equation, values: new Map() }
  }
  const saved = last.values.get(format)
  if (saved) return saved
  const value = referenceNumbering(children, publishing, format)
  last.values.set(format, value)
  return value
}

export function useCitationStyle(style?: CitationStyle) {
  const [settled, setSettled] = useState<{ style: CitationStyle; format?: CitationFormatter }>()
  const format = style && (settled?.style === style && settled.format || getCitationStyle(style))
  const failed = !!settled && settled.style === style && !format
  const pending = style !== undefined && !format && !failed
  useEffect(() => {
    if (!style || !pending) return
    let mounted = true
    void loadCitationStyle(style).then(
      (format) => { if (mounted) setSettled({ style, format }) },
      () => { if (mounted) setSettled({ style }) },
    )
    return () => { mounted = false }
  }, [style, pending])
  return { format, failed, pending }
}
