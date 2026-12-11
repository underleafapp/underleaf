import Fuse from "fuse.js"

export type FuzzyKey = string | { name: string; weight: number }

export function createFuzzyIndex<T>(list: T[], keys: Array<FuzzyKey>, threshold = 0.4): Fuse<T> {
  return new Fuse(list, { keys, threshold, minMatchCharLength: 2, includeMatches: true })
}

export function searchFuzzy<T>(index: Fuse<T>, query: string): T[] {
  return index.search(query).map((r) => r.item)
}

export function substringFilter<T>(items: T[], query: string, toText: (item: T) => string[]): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return items
  return items.filter((item) => toText(item).some((text) => text?.toLowerCase().includes(q)))
}

export function filterWithFallback<T>(items: T[], index: Fuse<T> | null, query: string, toText: (item: T) => string[]): T[] {
  const q = query.trim()
  if (!q) return items
  const exact = substringFilter(items, query, toText)
  if (exact.length > 0) return exact
  if (!index) return items
  return searchFuzzy(index, query)
}