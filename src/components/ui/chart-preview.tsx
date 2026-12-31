import * as React from 'react'
import { chartHasData, chartThemeOf, renderChartSvg } from '@underleaf/document-export/chart-svg'
import { resolveTheme } from '@underleaf/document-core/theme'
import { useViewChartPalette, useViewPublishing } from '@/features/page-view/view-publishing'
import { normalizeChartData, type ChartDataset } from '@underleaf/document-export/chart-model'

/** Keep the editable table and both renderer surfaces on the same data. */
export function readChartData(element: Record<string, unknown>): { labels: string[]; datasets: ChartDataset[] } {
  const { labels, datasets } = normalizeChartData(element)
  // `points` is a derived scatter field; writing it back would add it to every edited series.
  return { labels, datasets: datasets.map(({ points: _points, ...dataset }) => dataset) }
}

/**
 * The editor preview draws the same SVG the PDF embeds, so every chart kind
 * looks identical in both places.
 */
export function ChartPreview({ element }: { element: Record<string, unknown> }) {
  const publishing = useViewPublishing()
  // The document's chart colors (palette, surface, corners), as print draws them.
  const palette = useViewChartPalette(publishing)
  const theme = React.useMemo(() => ({ ...chartThemeOf(resolveTheme(publishing)), palette }), [publishing, palette])
  // An empty chart prints one line; the page shows the same line (click the chart to add data).
  if (!chartHasData(normalizeChartData(element))) return <p>No chart data.</p>
  const { svg, description } = renderChartSvg(element, { fontFamily: 'inherit', theme })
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
