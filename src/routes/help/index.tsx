import { Link, createFileRoute } from "@tanstack/react-router"
import { ArrowRightIcon, MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react"
import { useMemo, useState } from "react"

import { LegalPageLayout } from "@/components/legal-page-layout"
import { HelpGuideNav } from "@/features/help/help-guide-nav"
import { guides } from "@/lib/help-content"
import { searchHelpContent } from "@/lib/help-search"
import { createFuzzyIndex, filterWithFallback } from "@/lib/fuzzy-search"
import { modDisplay } from "@/lib/platform"

export const Route = createFileRoute("/help/")({
  component: HelpPage,
})

const QUICK_SHORTCUTS = [
  { keys: "Cmd+Shift+K", label: "Command menu" },
  { keys: "/", label: "Insert a block" },
  { keys: "Cmd+S", label: "Save now" },
  { keys: "Cmd+Shift+P", label: "PDF preview" },
  { keys: "Cmd+Z", label: "Undo" },
]

function HelpPage() {
  const [query, setQuery] = useState("")
  const hasQuery = query.trim().length > 0
  const results = useMemo(() => (hasQuery ? searchHelpContent(query) : []), [hasQuery, query])
  const guideIndex = useMemo(() => createFuzzyIndex(guides, ["title", "description"]), [])
  const matchingGuides = hasQuery ? filterWithFallback(guides, guideIndex, query, (guide) => [guide.title, guide.description]) : guides

  return (
    <LegalPageLayout current="/help" initialActiveId="" items={[]} asideBefore={<HelpGuideNav />}>
      <main className="pt-10 pb-12 max-w-3xl">
        <div className="mb-8">
          <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">Help Center</h1>
          <p className="mt-2 text-muted-foreground">
            Guides for writing in Underleaf, working with your agent, and sharing documents.
          </p>
        </div>

        <div className="relative mb-10">
          <MagnifyingGlassIcon className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search the guides"
            aria-label="Search the guides"
            className="h-11 w-full rounded-xl border border-border/70 bg-background pl-10 pr-10 text-[15px] outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-foreground/30 [&::-webkit-search-cancel-button]:hidden"
          />
          {hasQuery && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground">
              <XIcon className="size-3.5" />
            </button>
          )}
        </div>

        {hasQuery && (
          <section className="mb-12">
            <h2 className="mb-4 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              {results.length > 0 ? `${results.length} match${results.length === 1 ? "" : "es"} in the guides` : `Nothing matches “${query.trim()}”`}
            </h2>
            <div className="divide-y divide-border/50 border-y border-border/50">
              {results.map((result, index) => (
                <Link
                  key={`${result.topic}-${result.sectionSlug}-${index}`}
                  to="/help/$topic"
                  params={{ topic: result.topic }}
                  hash={result.sectionSlug}
                  className="block py-3.5 transition-colors hover:bg-muted/30"
                >
                  <span className="text-xs text-muted-foreground">{result.topicTitle}</span>
                  <span className="mt-0.5 block font-medium">{result.sectionHeading}</span>
                  <span className="mt-1 block text-sm text-muted-foreground line-clamp-2">{result.snippet}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {matchingGuides.length > 0 && (
          <section>
            {hasQuery && <h2 className="mb-4 text-xs font-medium uppercase tracking-wider text-muted-foreground">Guides</h2>}
            <div className="divide-y divide-border/50 border-y border-border/50">
              {matchingGuides.map((guide) => (
                <Link
                  key={guide.slug}
                  to="/help/$topic"
                  params={{ topic: guide.slug }}
                  className="group flex items-center gap-4 py-4 transition-colors"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium group-hover:text-primary transition-colors">{guide.title}</span>
                    <span className="mt-0.5 block text-sm text-muted-foreground">{guide.description}</span>
                  </span>
                  <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                </Link>
              ))}
            </div>
          </section>
        )}

        {!hasQuery && (
          <>
            <section className="mt-14">
              <h2 className="text-xl font-medium">Shortcuts worth knowing</h2>
              <dl className="mt-4 grid gap-x-8 gap-y-2.5 sm:grid-cols-2">
                {QUICK_SHORTCUTS.map((shortcut) => (
                  <div key={shortcut.keys} className="flex items-center gap-3 text-[15px]">
                    <dt className="w-28 shrink-0">
                      <kbd className="inline-flex items-center rounded-md border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-xs text-foreground/80">{modDisplay(shortcut.keys)}</kbd>
                    </dt>
                    <dd className="text-foreground/80">{shortcut.label}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-sm text-muted-foreground">
                <Link to="/help/$topic" params={{ topic: "keyboard-shortcuts" }} className="text-primary hover:underline">See every shortcut</Link>
              </p>
            </section>

            <section className="mt-14">
              <h2 className="text-xl font-medium">Still stuck?</h2>
              <p className="mt-3 leading-relaxed text-foreground/80">
                Run <code className="font-mono text-[0.9em]">underleaf guide</code> in a terminal for the same guides offline. To report a problem or ask a question, open an issue on the Underleaf GitHub repository.
              </p>
            </section>
          </>
        )}
      </main>
    </LegalPageLayout>
  )
}
