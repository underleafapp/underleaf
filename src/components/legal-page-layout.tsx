import { scrollBehavior } from "@/lib/motion"
import type { ReactNode } from "react"
import { useEffect, useRef, useState } from "react"
import { Link } from "@tanstack/react-router"

import { MobileSections } from "@/components/mobile-sections"
import { LineNav, type LineNavItem } from "@/components/line-nav"
import { cn } from "@/lib/utils"

export type PublicPagePath = "/help" | "/privacy" | "/terms"

/** The same three links sit at the top of every standalone public page. */
export const PUBLIC_PAGE_LINKS: Array<{ label: string; to: PublicPagePath }> = [
  { label: "Help", to: "/help" },
  { label: "Privacy", to: "/privacy" },
  { label: "Terms", to: "/terms" },
]

export type LegalPageLayoutProps = {
  /** Which top link is the current page. */
  current: PublicPagePath
  children: ReactNode
  initialActiveId: string
  items: LineNavItem[]
  /** Extra navigation shown above "On this page" in the left column (e.g. the list of help guides). */
  asideBefore?: ReactNode
  /** Label for the section list. */
  sectionsLabel?: string
}

export function useLegalPageNavigation(
  items: LineNavItem[],
  initialActiveId: string,
) {
  const [activeId, setActiveId] = useState(initialActiveId)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return

    const handleScroll = () => {
      const scrollPosition = 140
      let current = items[0]?.href.replace("#", "") ?? initialActiveId

      for (const entry of items) {
        const id = entry.href.replace("#", "")
        const section = document.getElementById(id)
        if (section && section.getBoundingClientRect().top <= scrollPosition) {
          current = id
        }
      }
      setActiveId(current)
    }

    el.addEventListener("scroll", handleScroll, { passive: true })
    return () => el.removeEventListener("scroll", handleScroll)
  }, [initialActiveId, items])

  const navigateTo = (item: LineNavItem) => {
    const id = item.href.replace("#", "")
    const section = document.getElementById(id)
    if (section) {
      section.scrollIntoView({ behavior: scrollBehavior(), block: "start" })
    }
    setActiveId(id)
  }

  return {
    activeId,
    navigateTo,
    scrollRef,
  }
}

export function LegalPageLayout({
  current,
  children,
  initialActiveId,
  items,
  asideBefore,
  sectionsLabel = "On this page",
}: LegalPageLayoutProps) {
  const {
    activeId,
    navigateTo,
    scrollRef,
  } = useLegalPageNavigation(items, initialActiveId)

  return (
    <div className="flex flex-col h-dvh bg-background">
      <nav className="sticky top-0 z-10 flex items-center justify-between w-full max-w-6xl px-6 py-3 md:py-4 mx-auto bg-background/80 backdrop-blur-md">
        <Link to="/" className="flex items-center gap-2">
          <img src="/underleaf-icon.png" alt="Underleaf" className="h-5" />
          <span className="text-sm font-medium tracking-tight">Underleaf</span>
        </Link>
        <div className="flex items-center gap-5">
          {PUBLIC_PAGE_LINKS.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              aria-current={link.to === current ? "page" : undefined}
              className={cn(
                "text-sm transition-colors",
                link.to === current ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {link.label}
            </Link>
          ))}
        </div>
      </nav>

      <div className="flex-1 flex justify-center min-h-0">
        <div className="flex w-full max-w-6xl px-4 md:px-6 gap-8 md:gap-12 lg:gap-16">
          <aside className="hidden md:block shrink-0 w-48 pt-12 pb-12">
            {asideBefore}
            {items.length > 0 && (
              <div className="space-y-4">
                <p className="text-xs font-medium text-muted-foreground">
                  {sectionsLabel}
                </p>
                <LineNav
                  items={items}
                  activeHref={activeId ? `#${activeId}` : undefined}
                  onItemClick={navigateTo}
                />
              </div>
            )}
          </aside>

          <div ref={scrollRef} className="flex-1 min-w-0 overflow-y-auto scroll-fade">
            {children}

            <footer className="w-full max-w-3xl px-6 py-8 mt-16 border-t border-border/40">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>&copy; {new Date().getFullYear()} Underleaf</span>
                <div className="flex items-center gap-4">
                  <Link to="/" className="hover:text-foreground transition-colors">Home</Link>
                  {PUBLIC_PAGE_LINKS.filter((link) => link.to !== current).map((link) => (
                    <Link key={link.to} to={link.to} className="hover:text-foreground transition-colors">
                      {link.label}
                    </Link>
                  ))}
                </div>
              </div>
            </footer>
          </div>
        </div>
      </div>

      {items.length > 0 && (
        <MobileSections
          label={sectionsLabel}
          className="bottom-[calc(1rem+env(safe-area-inset-bottom,0px))]"
          sections={items.map((entry) => ({ key: entry.href, title: entry.title, active: activeId === entry.href.replace("#", "") }))}
          onPick={(href) => {
            const entry = items.find((item) => item.href === href)
            if (entry) navigateTo(entry)
          }}
        />
      )}
    </div>
  )
}
