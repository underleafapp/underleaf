"use client"

import { useEffect, useMemo, useState } from "react"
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
}

export function TOCMinimap({
  items,
  className,
  activeHeading: propActiveHeading,
  onItemClick,
  scrollContainerRef,
}: TOCMinimapProps) {
  const itemIds = useMemo(
    () => items.map((item) => item.url.replace(/^#/, "")),
    [items]
  )

  const detectedActiveHeading = useActiveHeading(itemIds, scrollContainerRef)
  const activeHeading =
    propActiveHeading !== undefined
      ? propActiveHeading.replace(/^#/, "")
      : detectedActiveHeading

  if (!items.length) {
    return null
  }

  const handleItemClick = (
    item: TOCItemType,
    e: React.MouseEvent<HTMLAnchorElement>
  ) => {
    e.preventDefault()
    if (onItemClick) {
      onItemClick(item, e)
    } else {
      scrollToHeading(item.url)
    }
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
            {items.map((item) => {
              const depth = item.depth ?? 2
              const isActive =
                item.url === `#${activeHeading}` ||
                item.url.replace(/^#/, "") === activeHeading
              return (
                <div
                  key={item.url}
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
          <div className="flex max-h-[50dvh] overflow-y-auto overscroll-contain">
            <ul className="flex size-full flex-col px-6 py-4 text-sm">
              {items.map((item) => {
                const depth = item.depth ?? 2
                const isActive =
                  item.url === `#${activeHeading}` ||
                  item.url.replace(/^#/, "") === activeHeading
                return (
                  <li key={item.url} className="flex py-1">
                    <a
                      href={item.url}
                      data-depth={depth}
                      data-active={isActive}
                      className={cn(
                        "line-clamp-2 w-full transition-[color] duration-200",
                        "text-muted-foreground hover:text-foreground data-active:text-foreground",
                        "data-[depth=3]:pl-4 data-[depth=4]:pl-8"
                      )}
                      onClick={(e) => handleItemClick(item, e)}
                    >
                      {item.title}
                    </a>
                  </li>
                )
              })}
            </ul>
          </div>
        </HoverCardContent>
      </HoverCard>
    </div>
  )
}

export function useActiveHeading(
  itemIds: string[],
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
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const id =
              entry.target.id ||
              entry.target.getAttribute("data-block-id") ||
              null
            if (id) {
              setActiveId(id.replace(/^block-|^heading-/, ""))
            }
          }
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
