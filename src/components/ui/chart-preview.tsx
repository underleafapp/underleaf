import { chartColor, normalizeChartData, type ChartDataset } from '@/lib/chart-model'
import { renderChartSvg } from '@underleaf/document-export/chart-svg'

export type { ChartDataset }
export { chartColor }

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
  const { svg, description } = renderChartSvg(element, { fontFamily: 'inherit' })
  return (
    <div
      role="img"
      aria-label={description}
      className="mx-auto w-full [&>svg]:h-auto [&>svg]:w-full"
      style={{ width: '100%' }}
      // The SVG is generated locally and every text value is XML-escaped.
      dangerouslySetInnerHTML={{ __html: svg.replace(/ role="img"/, ' aria-hidden="true"') }}
    />
  )
}
