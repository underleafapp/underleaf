import * as React from 'react'
import { chartHasData, chartThemeOf, renderChartSvg } from '@underleaf/document-export/chart-svg'
import { resolveTheme } from '@underleaf/document-core/theme'
import { useViewChartPalette, useViewPublishing } from '@/features/page-view/view-publishing'
import { normalizeChartData, type ChartDataset } from '@underleaf/document-export/chart-model'

/** Keep the editable table and both renderer surfaces on the same data. */
export function readChartData(element: Record<string, unknown>): { labels: string[]; datasets: ChartDataset[] } {
  const { labels, datasets, chartType } = normalizeChartData(element)
  const stored = Array.isArray(element.datasets) ? element.datasets as (ChartDataset | null)[] : []
  // Keep explicit points attached to their series; do not save points derived for preview.
  const series = datasets.map(({ points, ...dataset }, index) => {
    const explicit = stored[index]?.points
    if (!Array.isArray(explicit)) return dataset
    if (chartType !== 'scatter') return { ...dataset, points: explicit }
    return { ...dataset, points, data: points.map(([, y]) => y) }
  })
  const rows = series.reduce((count, dataset) => Math.max(count, dataset.data.length), labels.length)
  return {
    labels: Array.from({ length: rows }, (_, index) => labels[index] ?? String(index + 1)),
    datasets: series,
  }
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
