"use client"

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useEditorSelector, type PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { ListBulletsIcon } from "@phosphor-icons/react"
import { LineNav, type LineNavItem } from "@/components/line-nav"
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
export function extractBlockNavItems(nodes: unknown): LineNavItem[] {
  if (!Array.isArray(nodes)) return []
  const items: LineNavItem[] = []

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
    switch (type) {
      case "h1":
        title = text || "Heading 1"
        break
      case "h2":
        title = text || "Heading 2"
        break
      case "h3":
        title = text || "Heading 3"
        break
      case "h4":
        title = text || "Heading 4"
        break
      case "h5":
        title = text || "Heading 5"
        break
      case "h6":
        title = text || "Heading 6"
        break
      case "heading":
        title = text || "Heading"
        break
      case "code_block":
      case "code": {
        const lang = (node as Record<string, unknown>).lang || (node as Record<string, unknown>).language
        title = typeof lang === "string" && lang ? `Code (${lang})` : "Code block"
        break
      }
      case "table": {
        const cap = (node as Record<string, unknown>).caption
        title = typeof cap === "string" && cap ? `Table: ${cap}` : "Table"
        break
      }
      case "callout": {
        title = text ? `Callout: ${text.slice(0, 24)}${text.length > 24 ? "…" : ""}` : "Callout"
        break
      }
      case "math":
      case "equation": {
        const eq = (node as Record<string, unknown>).texExpression || (node as Record<string, unknown>).equation || text
        title = typeof eq === "string" && eq ? `Math: ${eq.slice(0, 20)}${eq.length > 20 ? "…" : ""}` : "Equation"
        break
      }
      case "mermaid": {
        const cap = (node as Record<string, unknown>).caption
        title = typeof cap === "string" && cap ? `Diagram: ${cap}` : "Diagram"
        break
      }
      case "chart":
      case "barchart": {
        const t = (node as Record<string, unknown>).title || (node as Record<string, unknown>).caption
        title = typeof t === "string" && t ? `Chart: ${t}` : "Chart"
        break
      }
      case "drawing": {
        const cap = (node as Record<string, unknown>).caption
        title = typeof cap === "string" && cap ? `Drawing: ${cap}` : "Drawing"
        break
      }
      case "blockquote": {
        title = text ? `Quote: ${text.slice(0, 24)}${text.length > 24 ? "…" : ""}` : "Quote"
        break
      }
      case "img":
      case "image":
      case "media_embed": {
        const cap = (node as Record<string, unknown>).caption || (node as Record<string, unknown>).name || (node as Record<string, unknown>).alt
        title = typeof cap === "string" && cap ? `Image: ${cap}` : "Image"
        break
      }
      case "toc":
        title = "Table of Contents"
        break
      case "academic":
      case "author_list":
        title = "Authors"
        break
      case "column_group":
      case "column":
        title = "Columns"
        break
      case "hr":
        title = "Divider"
        break
      case "p":
      case "paragraph":
      default: {
        if (!text) return
        title = text.length > 28 ? `${text.slice(0, 28)}…` : text
        break
      }
    }

    if (title) {
      items.push({
        title,
        href: `#${id}`,
      })
    }
  })

  if (items.length === 0 && nodes.length > 0) {
    const first = nodes[0] as Record<string, unknown>
    const firstId = typeof first?.id === "string" && first.id ? first.id : "block-0"
    items.push({
      title: "Document start",
      href: `#${firstId}`,
    })
  }

  return items
}

export function scrollToBlock(href: string) {
  const rawId = href.replace(/^#/, "")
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
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>
  className?: string
  onItemClick?: (item: LineNavItem) => void
}

const EditorBlocksNavStatic = memo(function EditorBlocksNavStatic({
  editor,
  scrollContainerRef,
  className,
  onItemClick,
  nodes: suppliedNodes,
}: EditorBlocksNavProps) {
  const items = useMemo(() => {
    try {
      const nodes = (suppliedNodes ?? editor.children) as Value
      return extractBlockNavItems(nodes)
    } catch {
      return []
    }
  }, [editor.children, suppliedNodes])

  const [activeHref, setActiveHref] = useState<string | undefined>(() => items[0]?.href)
  const isUserClickRef = useRef(false)
  const clickTimeoutRef = useRef<number | null>(null)

  // Track active block as user scrolls
  const updateActiveOnScroll = useCallback(() => {
    if (isUserClickRef.current || items.length === 0) return

    const container = scrollContainerRef?.current
    const containerTop = container ? container.getBoundingClientRect().top : 0
    const threshold = 180

    let current = items[0]?.href
    for (const item of items) {
      const rawId = item.href.replace(/^#/, "")
      const target =
        document.getElementById(rawId) ||
        document.getElementById(`block-${rawId}`) ||
        document.getElementById(`heading-${rawId}`) ||
        (document.querySelector(`[data-block-id="${rawId}"]`) as HTMLElement | null)

      if (target) {
        const top = target.getBoundingClientRect().top - containerTop
        if (top <= threshold) {
          current = item.href
        }
      }
    }

    if (current) {
      setActiveHref(current)
    }
  }, [items, scrollContainerRef])

  useEffect(() => {
    const container = scrollContainerRef?.current
    if (!container) return

    const handler = () => {
      requestAnimationFrame(updateActiveOnScroll)
    }

    container.addEventListener("scroll", handler, { passive: true })
    return () => {
      container.removeEventListener("scroll", handler)
    }
  }, [scrollContainerRef, updateActiveOnScroll])

  // Sync default active item if current is invalid
  useEffect(() => {
    if (items.length > 0 && (!activeHref || !items.some((it) => it.href === activeHref))) {
      setActiveHref(items[0].href)
    }
  }, [items, activeHref])

  const handleItemClick = useCallback(
    (item: LineNavItem, event: React.MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault()
      isUserClickRef.current = true
      setActiveHref(item.href)
      scrollToBlock(item.href)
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

  if (items.length === 0) return null

  return (
    <aside
      className={cn(
        "flex flex-col select-none text-left min-w-44 max-w-64",
        className
      )}
      aria-label="Blocks navigation"
    >
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-1.5 text-muted-foreground">
          <ListBulletsIcon className="size-3.5" />
          <span className="text-[11px] font-semibold uppercase tracking-wider">Blocks</span>
        </div>
        <span className="text-[10px] tabular-nums text-muted-foreground/60">
          {items.length} {items.length === 1 ? 'block' : 'blocks'}
        </span>
      </div>
      <div className="overflow-y-auto max-h-[calc(100vh-8rem)] pr-2 scrollbar-none">
        <LineNav
          className="w-full py-2"
          items={items}
          activeHref={activeHref}
          scrollActiveIntoView={false}
          onItemClick={handleItemClick}
        />
      </div>
    </aside>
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
