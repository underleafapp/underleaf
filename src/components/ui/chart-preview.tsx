import { chartColor, normalizeChartData, type ChartDataset } from '@/lib/chart-model'

export type { ChartDataset }
export { chartColor }

/** Keep the editable table and both renderer surfaces on the same data. */
export function readChartData(element: Record<string, unknown>): { labels: string[]; datasets: ChartDataset[] } {
  const { labels, datasets } = normalizeChartData(element)
  return { labels, datasets }
}

export function ChartPreview({ labels, datasets, showValues = false, barRadius = 2 }: { labels: string[]; datasets: ChartDataset[]; showValues?: boolean; barRadius?: number }) {
  if (!labels.length || !datasets.length) {
    return <p className="p-6 text-center text-xs text-muted-foreground">Add categories and a series to display your chart.</p>
  }
  let minimum = 0
  let maximum = 0
  for (const dataset of datasets) for (const value of dataset.data) {
    minimum = Math.min(minimum, value)
    maximum = Math.max(maximum, value)
  }
  // Scale first to keep a range spanning large positive and negative values
  // finite, and anchor every bar at zero instead of drawing negatives upward.
  const scale = Math.max(Math.abs(minimum), maximum, 1)
  const upper = maximum / scale
  const range = upper - minimum / scale || 1
  const zero = upper / range * 100

  return <div className="overflow-x-auto p-6" style={{ overflowX: "auto", padding: 24 }}>
    <div className="mx-auto flex h-48 min-w-max max-w-lg gap-6" style={{ display: "flex", height: 192, minWidth: "max-content", maxWidth: 512, gap: 24, margin: "auto" }}>
      {labels.map((label, index) => <div key={index} className="flex min-w-12 flex-1 flex-col items-center gap-2" style={{ display: "flex", minWidth: 48, flex: 1, flexDirection: "column", alignItems: "center", gap: 8 }}>
        <div className="relative flex h-full w-full justify-center gap-1" style={{ position: "relative", display: "flex", height: 160, width: "100%", justifyContent: "center", gap: 4 }}>
          <span aria-hidden className="absolute inset-x-0 border-t border-border" style={{ top: `${zero}%`, position: "absolute", left: 0, right: 0, borderTop: "1px solid #ddd" }} />
          {datasets.map((dataset, series) => {
            const value = dataset.data[index] ?? 0
            const height = Math.abs(value / scale) / range * 100
            return <div key={series} className="relative h-full w-4" style={{ position: "relative", height: "100%", width: 16 }}>
              <div
                role="img"
                aria-label={`${dataset.label || 'Series'}, ${label}: ${value}`}
                title={`${dataset.label || 'Series'}: ${value}`}
                className="absolute w-full rounded-sm"
                style={{ position: "absolute", width: "100%", borderRadius: Number.isFinite(barRadius) ? Math.max(0, Math.min(barRadius, 20)) : 2, top: `${value > 0 ? zero - height : zero}%`, height: `${height}%`, backgroundColor: chartColor(dataset, series) }}
              />
              {showValues && <span style={{ position: 'absolute', top: `${value > 0 ? zero - height : zero + height}%`, transform: value > 0 ? 'translate(-50%, -100%)' : 'translateX(-50%)', left: '50%', fontSize: 10, whiteSpace: 'nowrap' }}>{value}</span>}
            </div>
          })}
        </div>
        <span className="max-w-24 truncate text-[11px] text-muted-foreground" title={label}>{label}</span>
      </div>)}
    </div>
    <div className="mt-4 flex flex-wrap justify-center gap-4" style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 16, marginTop: 16 }}>
      {datasets.map((dataset, index) => <div key={index} className="flex items-center gap-1.5 text-xs text-muted-foreground" style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span className="size-2.5 rounded-sm" style={{ display: "inline-block", width: 10, height: 10, backgroundColor: chartColor(dataset, index) }} />
        <span>{dataset.label || 'Series'}</span>
      </div>)}
    </div>
  </div>
}
