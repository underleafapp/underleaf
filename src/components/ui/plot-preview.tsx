import * as React from 'react'
import { chartThemeOf } from '@underleaf/document-export/chart-svg'
import { resolveTheme } from '@underleaf/document-core/theme'
import { useDocumentStore } from '@/editor/document/store'
import { renderPlotSvg } from '@underleaf/document-export/function-plot-svg'


/** The editor preview draws the same SVG the PDF embeds, themed for dark mode like a chart. */
export function PlotPreview({ element }: { element: Record<string, unknown> }) {
  const publishing = useDocumentStore((state) => state.publishing)
  // The document's chart colors (palette, surface, corners), as print draws them.
  const theme = React.useMemo(() => chartThemeOf(resolveTheme(publishing)), [publishing])
  const { svg, description } = renderPlotSvg(element, { fontFamily: 'inherit', theme })
  return (
    <div
      role="img"
      aria-label={description}
      className="mx-auto w-full [&>svg]:h-auto [&>svg]:w-full"
      // The SVG is generated locally and every text value is XML-escaped.
      dangerouslySetInnerHTML={{ __html: svg.replace(/ role="img"/, ' aria-hidden="true"') }}
    />
  )
}
