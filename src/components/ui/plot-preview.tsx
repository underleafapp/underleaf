import { renderPlotSvg } from '@underleaf/document-export/function-plot-svg'

import { themeChartSvg } from './chart-preview'

/** The editor preview draws the same SVG the PDF embeds, themed for dark mode like a chart. */
export function PlotPreview({ element }: { element: Record<string, unknown> }) {
  const { svg, description } = renderPlotSvg(element, { fontFamily: 'inherit' })
  return (
    <div
      role="img"
      aria-label={description}
      className="mx-auto w-full [&>svg]:h-auto [&>svg]:w-full"
      // The SVG is generated locally and every text value is XML-escaped.
      dangerouslySetInnerHTML={{ __html: themeChartSvg(svg).replace(/ role="img"/, ' aria-hidden="true"') }}
    />
  )
}
