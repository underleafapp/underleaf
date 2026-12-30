import * as React from 'react'
import { chartThemeOf } from '@underleaf/document-export/chart-svg'
import { resolveTheme } from '@underleaf/document-core/theme'
import { useViewChartPalette, useViewPublishing } from '@/features/page-view/view-publishing'
import { normalizePlotData, renderPlotSvg } from '@underleaf/document-export/function-plot-svg'
import { usePlotSamples } from '@/lib/plot-samples'


/** The editor preview draws the same SVG the PDF embeds, themed for dark mode like a chart. */
export function PlotPreview({ element }: { element: Record<string, unknown> }) {
  const publishing = useViewPublishing()
  // The document's chart colors (palette, surface, corners), as print draws them.
  const palette = useViewChartPalette(publishing)
  const theme = React.useMemo(() => ({ ...chartThemeOf(resolveTheme(publishing)), palette }), [publishing, palette])
  const model = normalizePlotData(element)
  const { samples, pending } = usePlotSamples(model)
  if (pending) return <div role="status" data-plot-pending>Drawing graph…</div>
  if (!samples) return <div role="status" data-print-problem="The graph renderer could not load.">Graph unavailable</div>
  const { svg, description } = renderPlotSvg(model, samples, { fontFamily: 'inherit', theme })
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
