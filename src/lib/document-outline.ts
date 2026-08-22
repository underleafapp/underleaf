import { getDefaultBlockName, type Block } from "@/types/block"

export interface DocumentOutlineNode {
  id: string
  type: Block["type"]
  title: string
  index: number
  level: number | null
  disabled: boolean
  searchText: string
  children: DocumentOutlineNode[]
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

const NON_SEARCHABLE_DATA_KEYS = new Set(["file", "preview", "strokes"])
const SEARCH_NODE_LIMIT = 100_000

function collectSearchText(root: unknown, parts: string[], seen: WeakSet<object>): void {
  const pending: unknown[] = [root]
  let visited = 0

  while (pending.length > 0 && visited < SEARCH_NODE_LIMIT) {
    const value = pending.pop()
    visited += 1
    if (typeof value === "string") {
      const normalized = value.trim()
      if (normalized) parts.push(normalized)
      continue
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      parts.push(String(value))
      continue
    }
    if (!value || typeof value !== "object" || seen.has(value)) continue

    if (Array.isArray(value)) {
      seen.add(value)
      for (let index = value.length - 1; index >= 0; index -= 1) pending.push(value[index])
      continue
    }

    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) continue
    seen.add(value)
    const entries = Object.entries(value)
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const [key, nested] = entries[index]
      if (!NON_SEARCHABLE_DATA_KEYS.has(key)) pending.push(nested)
    }
  }
}

export function getBlockSearchText(block: Block): string {
  const parts: string[] = []
  collectSearchText(block.name, parts, new WeakSet())
  collectSearchText(block.data, parts, new WeakSet())
  return parts.join(" ")
}

export function getOutlineTitle(block: Block): string {
  const data = block.data as Record<string, unknown>
  const defaultName = getDefaultBlockName(block.type)
  const customName = text(block.name)
  if (customName && customName !== defaultName) return customName

  const candidates = [
    data.text,
    data.heading,
    data.title,
    data.content,
    data.caption,
    data.term,
    data.role,
    data.degree,
    data.company,
    data.school,
    data.name,
  ]
  return candidates.map(text).find(Boolean) || defaultName
}

export function structuralLevel(block: Block): number | null {
  if (block.type === "appendix") return 1
  if (block.type !== "section" && block.type !== "heading") return null
  const raw = (block.data as Record<string, unknown>)?.level
  return typeof raw === "number" && Number.isFinite(raw)
    ? Math.max(1, Math.min(6, Math.round(raw)))
    : 1
}

export function getAppendixLetter(index: number): string {
  let num = index
  let str = ""
  while (num > 0) {
    const mod = (num - 1) % 26
    str = String.fromCharCode(65 + mod) + str
    num = Math.floor((num - 1) / 26)
  }
  return str
}

export function computeHeadingNumbers(blocks: Block[]): Map<string, string> {
  const result = new Map<string, string>()
  const counters: number[] = []
  let appendixIndex = 0

  for (const block of blocks) {
    if (block.disabled) continue

    if (block.type === "appendix") {
      appendixIndex += 1
      const letter = getAppendixLetter(appendixIndex)
      result.set(block.id, letter)
      counters.length = 0
      continue
    }

    if (block.type === "section" || block.type === "heading") {
      const level = structuralLevel(block) ?? 1

      while (counters.length < level) {
        counters.push(counters.length === level - 1 ? 0 : 1)
      }
      counters[level - 1] += 1
      counters.length = level

      if (appendixIndex > 0) {
        const letter = getAppendixLetter(appendixIndex)
        const sub = counters.slice(1).join(".")
        result.set(block.id, sub ? `${letter}.${sub}` : letter)
      } else {
        result.set(block.id, counters.join("."))
      }
    }
  }

  return result
}

export function buildDocumentOutline(blocks: Block[]): DocumentOutlineNode[] {
  const roots: DocumentOutlineNode[] = []
  const sectionStack: DocumentOutlineNode[] = []

  blocks.forEach((block, index) => {
    const level = structuralLevel(block)
    const node: DocumentOutlineNode = {
      id: block.id,
      type: block.type,
      title: getOutlineTitle(block),
      index,
      level,
      disabled: Boolean(block.disabled),
      searchText: getBlockSearchText(block),
      children: [],
    }

    if (level !== null) {
      while (sectionStack.length > 0 && (sectionStack.at(-1)?.level ?? 0) >= level) {
        sectionStack.pop()
      }
      const parent = sectionStack.at(-1)
      if (parent) parent.children.push(node)
      else roots.push(node)
      sectionStack.push(node)
      return
    }

    const parent = sectionStack.at(-1)
    if (parent) parent.children.push(node)
    else roots.push(node)
  })

  return roots
}

export function filterDocumentOutline(nodes: DocumentOutlineNode[], query: string): DocumentOutlineNode[] {
  const normalized = query.trim().toLocaleLowerCase()
  if (!normalized) return nodes

  const visit = (node: DocumentOutlineNode): DocumentOutlineNode | null => {
    const children = node.children.map(visit).filter((child): child is DocumentOutlineNode => child !== null)
    const searchable = `${node.title} ${node.searchText} ${getDefaultBlockName(node.type)} ${node.type}`.toLocaleLowerCase()
    if (!searchable.includes(normalized) && children.length === 0) return null
    return { ...node, children }
  }

  return nodes.map(visit).filter((node): node is DocumentOutlineNode => node !== null)
}

export interface FlatOutlineNode {
  node: DocumentOutlineNode
  depth: number
  parentId: string | null
}

export function flattenDocumentOutline(
  nodes: DocumentOutlineNode[],
  collapsed: ReadonlySet<string> = new Set(),
): FlatOutlineNode[] {
  const flattened: FlatOutlineNode[] = []
  const visit = (items: DocumentOutlineNode[], depth: number, parentId: string | null) => {
    for (const node of items) {
      flattened.push({ node, depth, parentId })
      if (!collapsed.has(node.id)) visit(node.children, depth + 1, node.id)
    }
  }
  visit(nodes, 0, null)
  return flattened
}
