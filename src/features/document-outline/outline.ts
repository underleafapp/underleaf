/** Shared document-outline extraction and browser navigation primitives. */

export interface OutlineItem {
  title: string
  url: string
  depth: number
}

export function getOutlineNodeText(node: unknown): string {
  if (!node || typeof node !== "object") return ""
  if ("text" in node && typeof (node as Record<string, unknown>).text === "string") {
    return (node as Record<string, unknown>).text as string
  }
  if ("children" in node && Array.isArray((node as Record<string, unknown>).children)) {
    return ((node as Record<string, unknown>).children as unknown[]).map(getOutlineNodeText).join("")
  }
  return ""
}

const HEADING_TYPES = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "heading"])

export function getOutlineNodeId(node: unknown, index: number): string {
  if (node && typeof node === "object") {
    const id = (node as Record<string, unknown>).id
    if (typeof id === "string" && id.trim().length > 0) return id
  }
  return `block-${index}`
}

/** Return only semantic heading ids for intersection-based active navigation. */
export function extractHeadingIds(nodes: unknown): string[] {
  if (!Array.isArray(nodes)) return []

  const ids: string[] = []
  for (const [index, node] of nodes.entries()) {
    if (!node || typeof node !== "object") continue
    const type = (node as Record<string, unknown>).type
    if (!HEADING_TYPES.has(typeof type === "string" ? type : "")) continue
    ids.push(getOutlineNodeId(node, index))
  }
  return ids
}

/** Convert Plate top-level blocks into stable, human-readable navigation items. */
export function extractDocumentOutline(nodes: unknown): OutlineItem[] {
  if (!Array.isArray(nodes)) return []
  const items: OutlineItem[] = []

  nodes.forEach((node, index) => {
    if (!node || typeof node !== "object") return
    const record = node as Record<string, unknown>
    const id = getOutlineNodeId(node, index)
    const type = typeof record.type === "string" ? record.type : "p"
    const text = getOutlineNodeText(node).trim()

    let title = ""
    let depth = 2
    switch (type) {
      case "h1":
        title = text || "Heading 1"
        depth = 2
        break
      case "h2":
        title = text || "Heading 2"
        depth = 2
        break
      case "h3":
        title = text || "Heading 3"
        depth = 3
        break
      case "h4":
        title = text || "Heading 4"
        depth = 4
        break
      case "h5":
        title = text || "Heading 5"
        depth = 4
        break
      case "h6":
        title = text || "Heading 6"
        depth = 4
        break
      case "heading":
        title = text || "Heading"
        depth = 2
        break
      case "code_block":
      case "code": {
        const lang = record.lang || record.language
        title = typeof lang === "string" && lang ? `Code (${lang})` : "Code block"
        depth = 3
        break
      }
      case "table": {
        const caption = record.caption
        title = typeof caption === "string" && caption ? `Table: ${caption}` : "Table"
        depth = 3
        break
      }
      case "callout":
        title = text ? `Callout: ${text.slice(0, 24)}${text.length > 24 ? "…" : ""}` : "Callout"
        depth = 3
        break
      case "math":
      case "equation": {
        const equation = record.texExpression || record.equation || text
        title = typeof equation === "string" && equation
          ? `Math: ${equation.slice(0, 20)}${equation.length > 20 ? "…" : ""}`
          : "Equation"
        depth = 3
        break
      }
      case "mermaid": {
        const caption = record.caption
        title = typeof caption === "string" && caption ? `Diagram: ${caption}` : "Diagram"
        depth = 3
        break
      }
      case "chart":
      case "barchart": {
        const chartTitle = record.title || record.caption
        title = typeof chartTitle === "string" && chartTitle ? `Chart: ${chartTitle}` : "Chart"
        depth = 3
        break
      }
      case "drawing": {
        const caption = record.caption
        title = typeof caption === "string" && caption ? `Drawing: ${caption}` : "Drawing"
        depth = 3
        break
      }
      case "blockquote":
        title = text ? `Quote: ${text.slice(0, 24)}${text.length > 24 ? "…" : ""}` : "Quote"
        depth = 3
        break
      case "img":
      case "image":
      case "media_embed": {
        const caption = record.caption || record.name || record.alt
        title = typeof caption === "string" && caption ? `Image: ${caption}` : "Image"
        depth = 3
        break
      }
      case "toc":
        title = "Table of Contents"
        depth = 2
        break
      case "academic":
      case "author_list":
        title = "Authors"
        depth = 2
        break
      case "column_group":
      case "column":
        title = "Columns"
        depth = 2
        break
      case "hr":
        title = "Divider"
        depth = 2
        break
      case "p":
      case "paragraph":
      default:
        if (!text) return
        title = text.length > 28 ? `${text.slice(0, 28)}…` : text
        depth = 2
        break
    }

    if (title) items.push({ title, url: `#${id}`, depth })
  })

  if (items.length === 0 && nodes.length > 0) {
    const first = nodes[0] as Record<string, unknown>
    const firstId = typeof first?.id === "string" && first.id ? first.id : "block-0"
    items.push({ title: "Document start", url: `#${firstId}`, depth: 2 })
  }

  return items
}

export function normalizedOutlineId(url: string): string {
  return url.replace(/^#/, "")
}

export function findOutlineTarget(url: string): HTMLElement | null {
  if (typeof document === "undefined") return null
  const rawId = normalizedOutlineId(url)
  return document.getElementById(rawId)
    || document.getElementById(`block-${rawId}`)
    || document.getElementById(`heading-${rawId}`)
    || (document.querySelector(`[data-block-id="${rawId}"]`) as HTMLElement | null)
}

export function scrollToOutlineTarget(url: string): HTMLElement | null {
  const target = findOutlineTarget(url)
  if (!target) return null
  const reduceMotion = typeof window !== "undefined"
    && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" })
  return target
}
