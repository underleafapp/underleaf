import { Link } from "@tanstack/react-router"

import { guides } from "@/lib/help-content"
import { cn } from "@/lib/utils"

/** The list of guides in the left column of every Help page. */
export function HelpGuideNav({ activeSlug }: { activeSlug?: string }) {
  return (
    <div className="mb-10 space-y-3">
      <Link to="/help" className="text-xs font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors">
        Guides
      </Link>
      <nav className="flex flex-col gap-1.5">
        {guides.map((guide) => {
          const active = guide.slug === activeSlug
          return (
            <Link
              key={guide.slug}
              to="/help/$topic"
              params={{ topic: guide.slug }}
              aria-current={active ? "page" : undefined}
              className={cn(
                "text-sm leading-snug transition-colors",
                active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {guide.title}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
