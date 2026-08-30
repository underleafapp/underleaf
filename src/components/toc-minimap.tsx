"use client"

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card"

export type TOCItemType = {
  title: React.ReactNode
  url: string
  depth: number
}

export type TOCMinimapProps = {
  /** @fumadocsHref #tocitemtype */
  items: TOCItemType[]
  className?: string
  activeHeading?: string
  onItemClick?: (item: TOCItemType, event: React.MouseEvent<HTMLAnchorElement>) => void
  scrollContainerRef?: React.RefObject<HTMLElement | null>
  /**
   * IDs that can drive the active-heading observer. The visible TOC can still
   * contain every block; only semantic headings need intersection tracking.
   */
  activeHeadingIds?: readonly string[]
}

const EMPTY_IDS: readonly string[] = []
const TOC_VIRTUALIZATION_THRESHOLD = 160
const TOC_ITEM_HEIGHT = 40
const TOC_OVERSCAN = 8
const MINIMAP_INDICATOR_LIMIT = 128

function normalizedId(url: string) {
  return url.replace(/^#/, "")
}

function isActiveItem(item: TOCItemType, activeHeading: string | null) {
  return item.url === `#${activeHeading}` || normalizedId(item.url) === activeHeading
}

type TOCItemLinkProps = {
  item: TOCItemType
  index: number
  totalCount: number
  activeHeading: string | null
  onItemClick: (item: TOCItemType, event: React.MouseEvent<HTMLAnchorElement>) => void
  virtualized?: boolean
}

const TOCItemLink = memo(function TOCItemLink({
  item,
  index,
  totalCount,
  activeHeading,
  onItemClick,
  virtualized = false,
}: TOCItemLinkProps) {
  const depth = item.depth ?? 2
  const active = isActiveItem(item, activeHeading)
  return (
    <li
      className="flex py-1"
      style={virtualized ? { height: TOC_ITEM_HEIGHT, boxSizing: "border-box" } : undefined}
      aria-setsize={virtualized ? totalCount : undefined}
      aria-posinset={virtualized ? index + 1 : undefined}
    >
      <a
        href={item.url}
        data-depth={depth}
        data-active={active}
        className={cn(
          "line-clamp-2 w-full transition-[color] duration-200",
          "text-muted-foreground hover:text-foreground data-active:text-foreground",
          "data-[depth=3]:pl-4 data-[depth=4]:pl-8"
        )}
        onClick={(event) => onItemClick(item, event)}
      >
        {item.title}
      </a>
    </li>
  )
})

type TOCListProps = {
  items: TOCItemType[]
  activeHeading: string | null
  onItemClick: (item: TOCItemType, event: React.MouseEvent<HTMLAnchorElement>) => void
}

/**
 * Keeps the complete TOC scrollable while bounding the number of mounted row
 * elements. A fixed row height is intentional: it lets us calculate the
 * window without measuring every title and keeps keyboard/click navigation
 * deterministic for very large documents.
 */
const TOCList = memo(function TOCList({ items, activeHeading, onItemClick }: TOCListProps) {
  const virtualized = items.length > TOC_VIRTUALIZATION_THRESHOLD
  const [scrollTop, setScrollTop] = useState(0)
  const viewportRef = useRef<HTMLDivElement>(null)
  const handleScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    setScrollTop(event.currentTarget.scrollTop)
  }, [])

  const viewportHeight = 320
  const firstVisible = virtualized
    ? Math.max(0, Math.floor(scrollTop / TOC_ITEM_HEIGHT) - TOC_OVERSCAN)
    : 0
  const visibleCount = virtualized
    ? Math.ceil(viewportHeight / TOC_ITEM_HEIGHT) + TOC_OVERSCAN * 2
    : items.length
  const lastVisible = virtualized
    ? Math.min(items.length, firstVisible + visibleCount)
    : items.length
  const visibleItems = virtualized ? items.slice(firstVisible, lastVisible) : items

  return (
    <div
      ref={viewportRef}
      data-testid="toc-list-viewport"
      className="flex max-h-[50dvh] min-h-0 overflow-y-auto overscroll-contain"
      onScroll={virtualized ? handleScroll : undefined}
    >
      {virtualized ? (
        <div
          className="relative w-full"
          style={{ height: items.length * TOC_ITEM_HEIGHT }}
          data-testid="toc-virtual-list"
          data-item-count={items.length}
        >
          <ul
            className="absolute inset-x-0 top-0 flex flex-col px-6 py-4 text-sm"
            style={{ transform: `translateY(${firstVisible * TOC_ITEM_HEIGHT}px)` }}
          >
            {visibleItems.map((item, offset) => (
              <TOCItemLink
                key={item.url}
                item={item}
                index={firstVisible + offset}
                totalCount={items.length}
                activeHeading={activeHeading}
                onItemClick={onItemClick}
                virtualized
              />
            ))}
          </ul>
        </div>
      ) : (
        <ul className="flex size-full flex-col px-6 py-4 text-sm">
          {items.map((item, index) => (
            <TOCItemLink
              key={item.url}
              item={item}
              index={index}
              totalCount={items.length}
              activeHeading={activeHeading}
              onItemClick={onItemClick}
            />
          ))}
        </ul>
      )}
    </div>
  )
})

function getMinimapIndexes(length: number, activeIndex: number) {
  if (length <= MINIMAP_INDICATOR_LIMIT) return Array.from({ length }, (_, index) => index)
  const indexes = new Set<number>([Math.max(0, activeIndex)])
  for (let index = 0; index < MINIMAP_INDICATOR_LIMIT; index += 1) {
    indexes.add(Math.round((index * (length - 1)) / (MINIMAP_INDICATOR_LIMIT - 1)))
  }
  return Array.from(indexes).sort((a, b) => a - b)
}

export function TOCMinimap({
  items,
  className,
  activeHeading: propActiveHeading,
  onItemClick,
  scrollContainerRef,
  activeHeadingIds,
}: TOCMinimapProps) {
  const observedHeadingIds = useMemo(() => {
    if (activeHeadingIds) return activeHeadingIds
    // Generic TOC callers do not have Plate node types available. Depth-2
    // entries are the safe semantic fallback; EditorBlocksNav passes exact
    // h1–h6 ids explicitly.
    return items
      .filter((item) => (item.depth ?? 2) <= 2)
      .map((item) => normalizedId(item.url))
  }, [activeHeadingIds, items])
  const detectedActiveHeading = useActiveHeading(
    propActiveHeading === undefined ? observedHeadingIds : EMPTY_IDS,
    scrollContainerRef
  )
  const activeHeading =
    propActiveHeading !== undefined
      ? normalizedId(propActiveHeading)
      : detectedActiveHeading

  const handleItemClick = useCallback((
    item: TOCItemType,
    e: React.MouseEvent<HTMLAnchorElement>
  ) => {
    e.preventDefault()
    if (onItemClick) {
      onItemClick(item, e)
    } else {
      scrollToHeading(item.url)
    }
  }, [onItemClick])

  const activeIndex = items.findIndex((item) => isActiveItem(item, activeHeading))
  const minimapIndexes = useMemo(
    () => getMinimapIndexes(items.length, activeIndex),
    [activeIndex, items.length]
  )

  if (!items.length) {
    return null
  }

  return (
    <div className={cn("ml-auto w-18", className)}>
      <HoverCard
        openDelay={0}
        closeDelay={0}
      >
        <HoverCardTrigger asChild>
          <div
            data-testid="toc-minimap-trigger"
            className="flex max-h-[50dvh] flex-col gap-3 overflow-hidden py-3 pl-6 opacity-100 transition-opacity duration-200 data-popup-open:opacity-0 cursor-pointer"
          >
            {minimapIndexes.map((index) => {
              const item = items[index]
              if (!item) return null
              const depth = item.depth ?? 2
              const isActive = isActiveItem(item, activeHeading)
              return (
                <div
                  key={item.url}
                  data-index={index}
                  data-depth={depth}
                  data-active={isActive}
                  className={cn(
                    "h-0.5 w-6 shrink-0 rounded-xs bg-ring/50 transition-[background-color] duration-200",
                    "data-[depth=3]:ml-2 data-[depth=3]:w-4",
                    "data-[depth=4]:ml-4 data-[depth=4]:w-2",
                    "data-active:bg-foreground"
                  )}
                />
              )
            })}
          </div>
        </HoverCardTrigger>

        <HoverCardContent
          className="w-56 overflow-hidden p-0 duration-200 data-[side=left]:slide-in-from-right-3 data-[side=left]:slide-out-to-right-3 data-open:zoom-in-100 data-closed:zoom-out-100"
          align="start"
          alignOffset={0}
          side="left"
          sideOffset={-60}
        >
          <TOCList
            items={items}
            activeHeading={activeHeading}
            onItemClick={handleItemClick}
          />
        </HoverCardContent>
      </HoverCard>
    </div>
  )
}

export function useActiveHeading(
  itemIds: readonly string[],
  scrollContainerRef?: React.RefObject<HTMLElement | null>
) {
  const [activeId, setActiveId] = useState<string | null>(itemIds[0] ?? null)

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      setActiveId(itemIds[0] ?? null)
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        const entry = visible[0]
        if (entry) {
          const id =
            entry.target.id ||
            entry.target.getAttribute("data-block-id") ||
            null
          if (id) setActiveId(id.replace(/^block-|^heading-/, ""))
        }
      },
      {
        root: scrollContainerRef?.current ?? null,
        rootMargin: "0% 0% -80% 0%",
        threshold: 0.98,
      }
    )

    for (const id of itemIds ?? []) {
      const element =
        document.getElementById(id) ||
        document.getElementById(`block-${id}`) ||
        document.getElementById(`heading-${id}`) ||
        document.querySelector(`[data-block-id="${id}"]`)
      if (element) {
        observer.observe(element)
      }
    }

    return () => {
      observer.disconnect()
    }
  }, [itemIds, scrollContainerRef])

  return activeId
}

export function scrollToHeading(url: string) {
  if (typeof window !== "undefined") {
    try {
      window.history.pushState(null, "", url)
    } catch {
      // ignore
    }
  }
  const rawId = url.replace(/^#/, "")
  const element =
    document.getElementById(rawId) ||
    document.getElementById(`block-${rawId}`) ||
    document.getElementById(`heading-${rawId}`) ||
    (document.querySelector(`[data-block-id="${rawId}"]`) as HTMLElement | null)

  if (element) {
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    element.scrollIntoView({
      behavior: reduceMotion ? "auto" : "smooth",
      block: "start",
    })
  }
}
