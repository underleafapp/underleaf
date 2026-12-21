import type { VersionHistoryItem } from './version-history'

const DAY = 86_400_000

function dayStart(time: number): number {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/** "Today", "Yesterday", then the weekday and date. */
export function dayLabel(time: number): string {
  const today = dayStart(Date.now())
  const day = dayStart(time)
  if (day === today) return 'Today'
  if (day === today - DAY) return 'Yesterday'
  const sameYear = new Date(time).getFullYear() === new Date().getFullYear()
  return new Date(time).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
}

export const timeLabel = (time: number) => new Date(time).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

export function groupByDay(items: VersionHistoryItem[]): { label: string; items: VersionHistoryItem[] }[] {
  const groups: { label: string; items: VersionHistoryItem[] }[] = []
  for (const item of items) {
    const label = dayLabel(item.timestamp)
    const last = groups[groups.length - 1]
    if (last?.label === label) last.items.push(item)
    else groups.push({ label, items: [item] })
  }
  return groups
}
