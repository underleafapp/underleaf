"use client"

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useEditorSelector, type PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import { TOCMinimap, type TOCItemType } from "@/components/toc-minimap"
import {
  extractDocumentOutline,
  extractHeadingIds as extractHeadingIdsFromDocument,
  getOutlineNodeId as getNodeId,
  scrollToOutlineTarget,
} from "@/features/document-outline/outline"
import { cn } from "@/lib/utils"

// Keep the historical component exports stable while the outline service is
// shared by the block navigator and the TOC minimap.
export const extractHeadingIds = extractHeadingIdsFromDocument
export const extractBlockNavItems = extractDocumentOutline
export const scrollToBlock = scrollToOutlineTarget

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
  const previousItemsRef = useRef<TOCItemType[]>([])
  const previousHeadingIdsRef = useRef<string[]>([])
  const items = useMemo(() => {
    try {
      const nodes = (suppliedNodes ?? editor.children) as Value
      const activeIds = new Set<string>()
      const result: TOCItemType[] = []
      for (const [index, node] of nodes.entries()) {
        const id = getNodeId(node, index)
        const cacheKey = id
        activeIds.add(id)
        const cached = itemCacheRef.current.get(cacheKey)
        let item = cached?.node === node
          ? cached.item
          : extractBlockNavItems([node])[0] ?? null
        if (!cached || cached.node !== node) {
          // `extractBlockNavItems([node])` has no knowledge of the original
          // index for id-less legacy nodes. Keep their historical block-N URL
          // stable while V2 documents continue to use their persisted ids.
          if (item && item.url !== `#${id}`) item = { ...item, url: `#${id}` }
        }
        itemCacheRef.current.set(cacheKey, { node, item })
        if (item) result.push(item)
      }
      for (const id of itemCacheRef.current.keys()) {
        if (!activeIds.has(id)) itemCacheRef.current.delete(id)
      }
      if (result.length === 0 && nodes.length > 0) {
        const first = nodes[0] as { id?: unknown }
        result.push({ title: "Document start", url: `#${typeof first.id === "string" ? first.id : "block-0"}`, depth: 2 })
      }

      // Keep the array identity when only unrelated editor state changed. In
      // particular, this prevents the TOC effects from rebuilding their DOM
      // and observers for every text insertion in an unchanged block.
      const previous = previousItemsRef.current
      if (previous.length === result.length && result.every((item, index) => item === previous[index])) {
        return previous
      }
      previousItemsRef.current = result
      return result
    } catch {
      return []
    }
  }, [editor.children, suppliedNodes])

  const headingIds = useMemo(() => {
    const nodes = (suppliedNodes ?? editor.children) as Value
    const next = extractHeadingIds(nodes)
    const previous = previousHeadingIdsRef.current
    if (previous.length === next.length && next.every((id, index) => id === previous[index])) {
      return previous
    }
    previousHeadingIdsRef.current = next
    return next
  }, [editor.children, suppliedNodes])

  const itemKey = useMemo(
    () => items.map((item) => item.url).join("\u0000"),
    [items]
  )

  const [activeHref, setActiveHref] = useState<string | undefined>(() => items[0]?.url)
  const isUserClickRef = useRef(false)
  const clickTimeoutRef = useRef<number | null>(null)

  // Observe headings only. Paragraph and embed activity is tracked by the
  // single scroll listener below, avoiding one observer target per block.
  useEffect(() => {
    const container = scrollContainerRef?.current
    if (!container || headingIds.length === 0) return
    const targets = new Map<Element, string>()
    for (const id of headingIds) {
      const rawId = id.replace(/^#/, "")
      const target = document.getElementById(rawId)
        || document.getElementById(`block-${rawId}`)
        || document.getElementById(`heading-${rawId}`)
        || document.querySelector(`[data-block-id="${rawId}"]`)
      if (target) targets.set(target, `#${rawId}`)
    }
    if (targets.size === 0) return

    if (typeof IntersectionObserver === "undefined") {
      setActiveHref((current) => current ?? items[0]?.url)
      return
    }

    const observer = new IntersectionObserver((entries) => {
      if (isUserClickRef.current) return
      const visible = entries
        .filter((entry) => entry.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
      const url = visible[0] && targets.get(visible[0].target)
      if (url) setActiveHref((current) => current === url ? current : url)
    }, { root: container, rootMargin: "-160px 0px -55% 0px", threshold: [0, 1] })
    for (const target of targets.keys()) observer.observe(target)
    return () => observer.disconnect()
  }, [headingIds, scrollContainerRef])

  const blockTargetsRef = useRef<Array<{ element: Element; url: string }>>([])

  // Build a stable ordered target list only when block ids change. The
  // scroll handler below uses binary search over this list, so a 10k-block
  // document performs O(log n) geometry reads per frame instead of scanning
  // every block or registering an observer for every block.
  useEffect(() => {
    blockTargetsRef.current = items.flatMap((item) => {
      const rawId = item.url.replace(/^#/, "")
      const element = document.getElementById(rawId)
        || document.getElementById(`block-${rawId}`)
        || document.getElementById(`heading-${rawId}`)
        || document.querySelector(`[data-block-id="${rawId}"]`)
      return element ? [{ element, url: item.url }] : []
    })
  }, [itemKey])

  useEffect(() => {
    const container = scrollContainerRef?.current
    if (!container || typeof window === "undefined") return

    let frame: number | null = null
    const updateActiveBlock = () => {
      frame = null
      if (isUserClickRef.current) return
      const targets = blockTargetsRef.current
      if (targets.length === 0) return

      const containerTop = container.getBoundingClientRect().top
      const threshold = containerTop + 160
      let low = 0
      let high = targets.length
      while (low < high) {
        const middle = low + Math.floor((high - low) / 2)
        if (targets[middle].element.getBoundingClientRect().top <= threshold) low = middle + 1
        else high = middle
      }
      const current = targets[Math.max(0, low - 1)]
      if (current) setActiveHref((previous) => previous === current.url ? previous : current.url)
    }
    const scheduleUpdate = () => {
      if (frame !== null) return
      if (typeof window.requestAnimationFrame === "function") {
        frame = window.requestAnimationFrame(updateActiveBlock)
      } else {
        frame = window.setTimeout(updateActiveBlock, 0)
      }
    }

    container.addEventListener("scroll", scheduleUpdate, { passive: true })
    scheduleUpdate()
    return () => {
      container.removeEventListener("scroll", scheduleUpdate)
      if (frame !== null) {
        if (typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(frame)
        else window.clearTimeout(frame)
      }
    }
  }, [itemKey, scrollContainerRef])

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
        activeHeadingIds={headingIds}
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
