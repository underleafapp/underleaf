import { BLOCK_CATALOG, BLOCK_GROUPS, type BlockCatalogItem } from "@/lib/block-catalog"

function normalized(value: string): string {
  return value.trim().toLocaleLowerCase()
}

function score(item: BlockCatalogItem, query: string): number | null {
  if (!query) return 0
  const label = normalized(item.label)
  const type = normalized(item.type)
  const keywords = item.keywords.map(normalized)
  if (type === query || label === query) return 0
  if (type.startsWith(query) || label.startsWith(query)) return 1
  if (keywords.some((keyword) => keyword === query)) return 2
  if (keywords.some((keyword) => keyword.startsWith(query))) return 3
  if (label.includes(query) || type.includes(query)) return 4
  if (keywords.some((keyword) => keyword.includes(query))) return 5
  return null
}

export function filterSlashCommands(query: string): BlockCatalogItem[] {
  const needle = normalized(query)
  return BLOCK_CATALOG
    .map((item, index) => ({ item, index, score: score(item, needle) }))
    .filter((entry): entry is { item: BlockCatalogItem; index: number; score: number } => entry.score !== null)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map(({ item }) => item)
}

export function groupSlashCommands(items: readonly BlockCatalogItem[]): Array<{
  group: string
  items: BlockCatalogItem[]
}> {
  const included = new Set(items.map((item) => item.type))
  return BLOCK_GROUPS
    .map(({ group, items: groupItems }) => ({
      group,
      items: groupItems.filter((item) => included.has(item.type)),
    }))
    .filter(({ items: groupItems }) => groupItems.length > 0)
}
