import type { ReactNode } from "react"
import { useEffect, useRef, useState } from "react"
import { Link } from "@tanstack/react-router"
import { AnimatePresence, motion } from "motion/react"
import { ListBulletsIcon } from "@phosphor-icons/react"

import { Button } from "@/components/ui/button"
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
  const [mobileTocOpen, setMobileTocOpen] = useState(false)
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
      section.scrollIntoView({ behavior: "smooth", block: "start" })
    }
    setActiveId(id)
  }

  return {
    activeId,
    mobileTocOpen,
    navigateTo,
    scrollRef,
    setMobileTocOpen,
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
    mobileTocOpen,
    navigateTo,
    scrollRef,
    setMobileTocOpen,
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
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  {sectionsLabel}
                </p>
                <LineNav
                  items={items}
                  activeHref={activeId ? `#${activeId}` : undefined}
                  scrollActiveIntoView={false}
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

      {items.length > 0 && <div className="md:hidden fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] right-4 z-20">
        <Button
          variant="outline"
          size="sm"
          className="rounded-full shadow-lg bg-background/80 backdrop-blur-md h-10 px-4 gap-2"
          onClick={() => setMobileTocOpen((open) => !open)}
        >
          <ListBulletsIcon className="size-3.5" />
          Sections
        </Button>
      </div>}

      <AnimatePresence>
        {mobileTocOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-30 md:hidden"
          >
            <div className="absolute inset-0 bg-black/20 backdrop-blur-sm" onClick={() => setMobileTocOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.95 }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className="absolute bottom-20 right-4 left-4 rounded-xl border bg-card p-4 shadow-xl"
            >
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">
                {sectionsLabel}
              </p>
              <nav className="space-y-1">
                {items.map((entry) => {
                  const isActive = activeId === entry.href.replace("#", "")
                  return (
                    <button
                      type="button"
                      key={entry.href}
                      className={cn(
                        "block w-full text-left text-sm px-3 py-1.5 rounded-lg transition-colors",
                        isActive
                          ? "bg-accent text-foreground font-medium"
                          : "text-muted-foreground hover:text-foreground hover:bg-accent/50",
                      )}
                      onClick={() => {
                        navigateTo(entry)
                        setMobileTocOpen(false)
                      }}
                    >
                      {entry.title}
                    </button>
                  )
                })}
              </nav>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
