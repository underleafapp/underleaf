export interface ChartDataset {
  label?: string
  data: number[]
  color?: string
  [key: string]: unknown
}

const COLORS = ['#3b82f6', '#ef4444', '#22c55e', '#eab308']

export function chartColor(dataset: ChartDataset, index: number): string {
  return dataset.color || COLORS[index % COLORS.length]
}

/** Keep the editable table and both renderer surfaces on the same data. */
export function readChartData(element: Record<string, unknown>): { labels: string[]; datasets: ChartDataset[] } {
  const labels = Array.isArray(element.labels) ? element.labels.map(String) : []
  const datasets = (Array.isArray(element.datasets) ? element.datasets : []).map((value) => {
    const record = value && typeof value === 'object' ? value : {}
    return {
      ...record,
      label: typeof record.label === 'string' ? record.label : 'Series',
      data: labels.map((_, index) => {
        const number = Number(record.data?.[index] ?? 0)
        return Number.isFinite(number) ? number : 0
      }),
    } as ChartDataset
  })
  return { labels, datasets }
}

export function ChartPreview({ labels, datasets }: { labels: string[]; datasets: ChartDataset[] }) {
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

  return <div className="overflow-x-auto p-6">
    <div className="mx-auto flex h-48 min-w-max max-w-lg gap-6">
      {labels.map((label, index) => <div key={index} className="flex min-w-12 flex-1 flex-col items-center gap-2">
        <div className="relative flex h-full w-full justify-center gap-1">
          <span aria-hidden className="absolute inset-x-0 border-t border-border" style={{ top: `${zero}%` }} />
          {datasets.map((dataset, series) => {
            const value = dataset.data[index] ?? 0
            const height = Math.abs(value / scale) / range * 100
            return <div key={series} className="relative h-full w-4">
              <div
                role="img"
                aria-label={`${dataset.label || 'Series'}, ${label}: ${value}`}
                title={`${dataset.label || 'Series'}: ${value}`}
                className="absolute w-full rounded-sm"
                style={{ top: `${value > 0 ? zero - height : zero}%`, height: `${height}%`, backgroundColor: chartColor(dataset, series) }}
              />
            </div>
          })}
        </div>
        <span className="max-w-24 truncate text-[11px] text-muted-foreground" title={label}>{label}</span>
      </div>)}
    </div>
    <div className="mt-4 flex flex-wrap justify-center gap-4">
      {datasets.map((dataset, index) => <div key={index} className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="size-2.5 rounded-sm" style={{ backgroundColor: chartColor(dataset, index) }} />
        <span>{dataset.label || 'Series'}</span>
      </div>)}
    </div>
  </div>
}
