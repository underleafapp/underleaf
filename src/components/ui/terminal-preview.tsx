import * as React from 'react'
import { renderTerminalSvg } from '@underleaf/document-export/terminal-svg'
import { cn } from '@/lib/utils'

/** The editor draws the same SVG the PDF embeds. Unsized, it keeps its natural size (as print does) and shrinks to fit the page. */
export function TerminalPreview({ element, sized }: { element: Record<string, unknown>; sized?: boolean }) {
  const { svg, description } = React.useMemo(() => renderTerminalSvg(element), [element])
  return (
    <div
      role="img"
      aria-label={description}
      className={cn('flex w-full justify-center [&>svg]:h-auto [&>svg]:max-w-full [&>svg]:max-h-[calc(var(--ul-content-h,100vh)-5rem)]', sized ? '[&>svg]:w-full' : '[&>svg]:w-auto')}
      // The SVG is generated locally and every text value is XML-escaped.
      dangerouslySetInnerHTML={{ __html: svg.replace(/ role="img"/, ' aria-hidden="true"') }}
    />
  )
}
