"use client"

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useEditorSelector, type PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { TOCMinimap, type TOCItemType } from "@/components/toc-minimap"
import { cn } from "@/lib/utils"

function getNodeText(node: unknown): string {
  if (!node || typeof node !== "object") return ""
  if ("text" in node && typeof (node as Record<string, unknown>).text === "string") {
    return (node as Record<string, unknown>).text as string
  }
  if ("children" in node && Array.isArray((node as Record<string, unknown>).children)) {
    return ((node as Record<string, unknown>).children as unknown[]).map(getNodeText).join("")
  }
  return ""
}

/**
 * Extracts a list of navigational items from Plate editor top-level children blocks.
 */
export function extractBlockNavItems(nodes: unknown): TOCItemType[] {
  if (!Array.isArray(nodes)) return []
  const items: TOCItemType[] = []

  nodes.forEach((node, index) => {
    if (!node || typeof node !== "object") return
    const id =
      typeof (node as Record<string, unknown>).id === "string" &&
      ((node as Record<string, unknown>).id as string).trim().length > 0
        ? ((node as Record<string, unknown>).id as string)
        : `block-${index}`
    const type = typeof (node as Record<string, unknown>).type === "string" ? ((node as Record<string, unknown>).type as string) : "p"
    const text = getNodeText(node).trim()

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
        const lang = (node as Record<string, unknown>).lang || (node as Record<string, unknown>).language
        title = typeof lang === "string" && lang ? `Code (${lang})` : "Code block"
        depth = 3
        break
      }
      case "table": {
        const cap = (node as Record<string, unknown>).caption
        title = typeof cap === "string" && cap ? `Table: ${cap}` : "Table"
        depth = 3
        break
      }
      case "callout": {
        title = text ? `Callout: ${text.slice(0, 24)}${text.length > 24 ? "…" : ""}` : "Callout"
        depth = 3
        break
      }
      case "math":
      case "equation": {
        const eq = (node as Record<string, unknown>).texExpression || (node as Record<string, unknown>).equation || text
        title = typeof eq === "string" && eq ? `Math: ${eq.slice(0, 20)}${eq.length > 20 ? "…" : ""}` : "Equation"
        depth = 3
        break
      }
      case "mermaid": {
        const cap = (node as Record<string, unknown>).caption
        title = typeof cap === "string" && cap ? `Diagram: ${cap}` : "Diagram"
        depth = 3
        break
      }
      case "chart":
      case "barchart": {
        const t = (node as Record<string, unknown>).title || (node as Record<string, unknown>).caption
        title = typeof t === "string" && t ? `Chart: ${t}` : "Chart"
        depth = 3
        break
      }
      case "drawing": {
        const cap = (node as Record<string, unknown>).caption
        title = typeof cap === "string" && cap ? `Drawing: ${cap}` : "Drawing"
        depth = 3
        break
      }
      case "blockquote": {
        title = text ? `Quote: ${text.slice(0, 24)}${text.length > 24 ? "…" : ""}` : "Quote"
        depth = 3
        break
      }
      case "img":
      case "image":
      case "media_embed": {
        const cap = (node as Record<string, unknown>).caption || (node as Record<string, unknown>).name || (node as Record<string, unknown>).alt
        title = typeof cap === "string" && cap ? `Image: ${cap}` : "Image"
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
      default: {
        if (!text) return
        title = text.length > 28 ? `${text.slice(0, 28)}…` : text
        depth = 2
        break
      }
    }

    const item: TOCItemType | null = title ? {
      title,
      url: `#${id}`,
      depth,
    } : null
    if (item) items.push(item)
  })

  if (items.length === 0 && nodes.length > 0) {
    const first = nodes[0] as Record<string, unknown>
    const firstId = typeof first?.id === "string" && first.id ? first.id : "block-0"
    items.push({
      title: "Document start",
      url: `#${firstId}`,
      depth: 2,
    })
  }

  return items
}

export function scrollToBlock(url: string) {
  const rawId = url.replace(/^#/, "")
  const target =
    document.getElementById(rawId) ||
    document.getElementById(`block-${rawId}`) ||
    document.getElementById(`heading-${rawId}`) ||
    (document.querySelector(`[data-block-id="${rawId}"]`) as HTMLElement | null)

  if (target) {
    const reduceMotion = typeof window !== "undefined"
      && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" })
  }
}

export interface EditorBlocksNavProps {
  editor: PlateEditor
  nodes?: Value
  minItems?: number
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>
  className?: string
  onItemClick?: (item: TOCItemType) => void
}

const EditorBlocksNavStatic = memo(function EditorBlocksNavStatic({
  editor,
  scrollContainerRef,
  className,
  onItemClick,
  nodes: suppliedNodes,
  minItems = 1,
}: EditorBlocksNavProps) {
  const itemCacheRef = useRef(new Map<string, { node: unknown; item: TOCItemType | null }>())
  const items = useMemo(() => {
    try {
      const nodes = (suppliedNodes ?? editor.children) as Value
      const activeIds = new Set<string>()
      const result: TOCItemType[] = []
      for (const node of nodes) {
        const id = typeof (node as { id?: unknown }).id === "string"
          ? (node as unknown as { id: string }).id
          : null
        if (!id) continue
        activeIds.add(id)
        const cached = itemCacheRef.current.get(id)
        const item = cached?.node === node
          ? cached.item
          : extractBlockNavItems([node])[0] ?? null
        itemCacheRef.current.set(id, { node, item })
        if (item) result.push(item)
      }
      for (const id of itemCacheRef.current.keys()) {
        if (!activeIds.has(id)) itemCacheRef.current.delete(id)
      }
      if (result.length === 0 && nodes.length > 0) {
        const first = nodes[0] as { id?: unknown }
        result.push({ title: "Document start", url: `#${typeof first.id === "string" ? first.id : "block-0"}`, depth: 2 })
      }
      return result
    } catch {
      return []
    }
  }, [editor.children, suppliedNodes])

  const [activeHref, setActiveHref] = useState<string | undefined>(() => items[0]?.url)
  const isUserClickRef = useRef(false)
  const clickTimeoutRef = useRef<number | null>(null)

  useEffect(() => {
    const container = scrollContainerRef?.current
    if (!container) return
    const activeIndex = Math.max(0, items.findIndex((item) => item.url === activeHref))
    const visibleItems = items.slice(Math.max(0, activeIndex - 16), activeIndex + 17)
    const targets = new Map<Element, string>()
    for (const item of visibleItems) {
      const rawId = item.url.replace(/^#/, "")
      const target = document.getElementById(rawId)
        || document.getElementById(`block-${rawId}`)
        || document.getElementById(`heading-${rawId}`)
        || document.querySelector(`[data-block-id="${rawId}"]`)
      if (target) targets.set(target, item.url)
    }
    if (targets.size === 0) return

    if (typeof IntersectionObserver === "undefined") {
      setActiveHref(items[0]?.url)
      return
    }

    const observer = new IntersectionObserver((entries) => {
      if (isUserClickRef.current) return
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
      const url = visible[0] && targets.get(visible[0].target)
      if (url) setActiveHref(url)
    }, { root: container, rootMargin: "-160px 0px -55% 0px", threshold: [0, 1] })
    for (const target of targets.keys()) observer.observe(target)
    return () => observer.disconnect()
  }, [activeHref, items, scrollContainerRef])

  // Sync default active item if current is invalid
  useEffect(() => {
    if (items.length > 0 && (!activeHref || !items.some((it) => it.url === activeHref))) {
      setActiveHref(items[0].url)
    }
  }, [items, activeHref])

  const handleItemClick = useCallback(
    (item: TOCItemType, event: React.MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault()
      isUserClickRef.current = true
      setActiveHref(item.url)
      scrollToBlock(item.url)
      onItemClick?.(item)

      if (clickTimeoutRef.current) {
        window.clearTimeout(clickTimeoutRef.current)
      }
      clickTimeoutRef.current = window.setTimeout(() => {
        isUserClickRef.current = false
      }, 700)
    },
    [onItemClick]
  )

  if (items.length < minItems) return null

  return (
    <div
      className={cn(
        "flex flex-col items-end select-none",
        className
      )}
      aria-label="Blocks navigation"
    >
      <TOCMinimap
        items={items}
        activeHeading={activeHref}
        scrollContainerRef={scrollContainerRef}
        onItemClick={handleItemClick}
      />
    </div>
  )
})

function LiveEditorBlocksNav(props: EditorBlocksNavProps) {
  const nodes = useEditorSelector((currentEditor) => currentEditor.children, []) as Value
  return <EditorBlocksNavStatic {...props} nodes={nodes} />
}

export const EditorBlocksNav = memo(function EditorBlocksNav(props: EditorBlocksNavProps) {
  // Keep the static fallback useful for isolated renderers/tests that provide
  // a minimal editor object, while real Plate editors subscribe to versioned
  // editor changes instead of relying on children array identity.
  if (typeof (props.editor as unknown as { api?: unknown }).api === 'object') {
    return <LiveEditorBlocksNav {...props} />
  }
  return <EditorBlocksNavStatic {...props} />
})
