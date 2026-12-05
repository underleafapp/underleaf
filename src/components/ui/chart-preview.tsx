import * as React from 'react'
import { chartThemeOf } from '@underleaf/document-export/chart-svg'
import { resolveTheme } from '@underleaf/document-core/theme'
import { useDocumentStore } from '@/editor/document/store'
import { chartColor, normalizeChartData, type ChartDataset } from '@/lib/chart-model'
import { chartHasData, renderChartSvg } from '@underleaf/document-export/chart-svg'

export type { ChartDataset }
export { chartColor }

/** Keep the editable table and both renderer surfaces on the same data. */
export function readChartData(element: Record<string, unknown>): { labels: string[]; datasets: ChartDataset[] } {
  const { labels, datasets } = normalizeChartData(element)
  // `points` is a derived scatter field; writing it back would add it to every edited series.
  return { labels, datasets: datasets.map(({ points: _points, ...dataset }) => dataset) }
}

/**
 * The SVG uses fixed print colors. On screen, its neutral inks follow the
 * theme so labels and grid lines stay readable in dark mode; series colors
 * are left alone.
 */
const THEMED: ReadonlyArray<readonly [RegExp, string]> = [
  [/fill="#1f2937"/g, 'style="fill:var(--chart-ink)"'],
  [/fill="#6b7280"/g, 'style="fill:var(--chart-muted)"'],
  [/stroke="#e5e7eb"/g, 'style="stroke:var(--chart-grid)"'],
  [/stroke="#9ca3af"/g, 'style="stroke:var(--chart-axis)"'],
  [/(<circle [^>]*)fill="#ffffff"/g, '$1style="fill:var(--chart-surface)"'],
  [/(<rect [^>]*)fill="#ffffff"/g, '$1style="fill:var(--chart-surface)"'],
  [/stroke="#ffffff"/g, 'style="stroke:var(--chart-surface)"'],
]

export function themeChartSvg(svg: string): string {
  return THEMED.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), svg)
}

/**
 * The editor preview draws the same SVG the PDF embeds, so every chart kind
 * looks identical in both places.
 */
export function ChartPreview({ element }: { element: Record<string, unknown> }) {
  const publishing = useDocumentStore((state) => state.publishing)
  // The document's chart colors (palette, surface, corners), as print draws them.
  const theme = React.useMemo(() => chartThemeOf(resolveTheme(publishing)), [publishing])
  // An empty chart prints one line; the page shows the same line (click the chart to add data).
  if (!chartHasData(normalizeChartData(element))) return <p>No chart data.</p>
  const { svg, description } = renderChartSvg(element, { fontFamily: 'inherit', theme })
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
