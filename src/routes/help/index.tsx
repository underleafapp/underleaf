import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { MagnifyingGlassIcon, ArrowRightIcon, BookIcon, FileTextIcon, KeyboardIcon, QuestionIcon, LightbulbIcon, ListIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent } from "@/components/ui/sheet"
import { AppSidebar } from "@/features/navigation/app-sidebar"
import { guides } from "@/lib/help-content"
import { searchHelpContent } from "@/lib/help-search"
import { createFuzzyIndex, filterWithFallback } from "@/lib/fuzzy-search"
import { modDisplay } from "@/lib/platform"
import { useMemo, useState } from "react"

export const Route = createFileRoute("/help/")({
  component: HelpPage,
})

const guideIcons: Record<string, typeof BookIcon> = {
  "getting-started": BookIcon,
  "node-types": FileTextIcon,
  "keyboard-shortcuts": KeyboardIcon,
  tips: LightbulbIcon,
  about: QuestionIcon,
}

function HelpPage() {
  const navigate = useNavigate()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [query, setQuery] = useState("")
  const results = searchHelpContent(query)
  const hasQuery = query.trim().length > 0

  const guideIndex = useMemo(() => createFuzzyIndex(guides, ["title", "description"]), [])
  const matchingGuides = filterWithFallback(guides, guideIndex, query, (g) => [g.title, g.description])

  return (
    <div className="flex flex-col h-dvh overflow-hidden overscroll-none bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
      <div className="flex flex-1 min-h-0 relative">
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <aside className="hidden md:flex flex-col shrink-0 w-80 mac:w-[260px] bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent mac:border-r mac:border-border/60">
            <AppSidebar onClose={() => setSheetOpen(false)} />
          </aside>

          <SheetContent side="left" className="w-80 p-0" showCloseButton={false}>
            <AppSidebar onClose={() => setSheetOpen(false)} />
          </SheetContent>

          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background rounded-none md:rounded-2xl m-0 md:mb-3 md:mr-3 md:mt-3 border border-border/40 shadow-xs mac:rounded-none mac:mb-0 mac:mr-0 mac:mt-0">
            <div className="flex items-center justify-between px-4 md:px-6 py-3 shrink-0 border-b border-border/50 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setSheetOpen(true)}
                  className="md:hidden size-8 flex items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors text-foreground/70 -ml-1 shrink-0 cursor-pointer"
                  aria-label="Open navigation"
                >
                  <ListIcon className="size-5" />
                </button>
                <div className="min-w-0">
                  <h1 className="text-base md:text-lg font-semibold tracking-tight truncate">Help Center</h1>
                  <p className="text-xs text-muted-foreground mt-0.5 hidden sm:block">
                    {guides.length} guides to help you get started
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="relative w-full max-w-40 sm:max-w-56">
                  <MagnifyingGlassIcon className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    placeholder="Search guides..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="pl-8 h-8.5 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40 mac-sb-search"
                  />
                </div>
              </div>
            </div>

          <div className="flex-1 overflow-y-auto px-6 pb-6">
            <div className="pt-6">
              {!hasQuery ? (
                <>
                  <div className="mb-6">
                    <h2 className="text-sm text-muted-foreground">All guides</h2>
                  </div>
                  <div className="divide-y divide-border/40">
                    {guides.map((guide) => {
                      const Icon = guideIcons[guide.slug]
                      return (
                        <button type="button"
                          key={guide.slug}
                          onClick={() => navigate({ to: "/help/$topic", params: { topic: guide.slug } })}
                          className="flex w-full items-center gap-3 px-4 py-3 rounded-lg text-left transition-colors hover:bg-neutral-200/40 dark:hover:bg-neutral-800/40"
                        >
                          {Icon && <Icon className="size-4 text-primary shrink-0" />}
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium">{guide.title}</div>
                            <div className="text-xs text-muted-foreground/60 truncate">
                              {guide.description}
                            </div>
                          </div>
                          <ArrowRightIcon className="size-4 text-muted-foreground/40 shrink-0" />
                        </button>
                      )
                    })}
                  </div>

                  <div className="mt-10 border-t border-border/40 pt-8">
                    <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-4">Quick tips</h3>
                    <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">{modDisplay("Cmd+Alt+N")}</kbd>
                        <span>New document</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">{modDisplay("Cmd+/")}</kbd>
                        <span>Help center</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">{modDisplay("Cmd+Enter")}</kbd>
                        <span>Compile PDF</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">{modDisplay("Cmd+Shift+Enter")}</kbd>
                        <span>Download PDF</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">{modDisplay("Cmd+Alt+Y")}</kbd>
                        <span>Version history</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">{modDisplay("Cmd+Z")}</kbd>
                        <span>Undo / Redo</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-10 flex items-center justify-center gap-4 text-xs text-muted-foreground border-t border-border/40 pt-6">
                    <span>© {new Date().getFullYear()} Underleaf</span>
                    <span className="text-muted-foreground/30">·</span>
                    <button type="button" onClick={() => window.open("/privacy", "_self")} className="hover:text-foreground transition-colors">
                      Privacy Policy
                    </button>
                  </div>
                </>
              ) : (
                <div>
                  <div className="mb-6">
                    <h2 className="text-lg font-bold">
                      {results.length > 0
                        ? `Results for "${query}"`
                        : `No results for "${query}"`}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      {results.length > 0
                        ? `${results.length} match${results.length === 1 ? "" : "es"} found`
                        : "Try a different search term"}
                    </p>
                  </div>
                  {matchingGuides.length > 0 && (
                    <div className="mb-8">
                      <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">
                        Guides
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {matchingGuides.map((guide) => {
                          const Icon = guideIcons[guide.slug]
                          return (
                            <button type="button"
                              key={guide.slug}
                              onClick={() => navigate({ to: "/help/$topic", params: { topic: guide.slug } })}
                            >
                              <Button variant="secondary" size="xs" className="gap-1.5">
                                {Icon && <Icon className="size-3" />}
                                {guide.title}
                              </Button>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}
                  {results.length > 0 && (
                    <div className="space-y-2">
                      {groupResults(results).map((group) => (
                        <div key={group.topic}>
                          <button type="button"
                            onClick={() => navigate({ to: "/help/$topic", params: { topic: group.topic } })}
                            className="block text-sm font-semibold text-primary hover:underline mb-1"
                          >
                            {group.topicTitle}
                          </button>
                          <div className="space-y-1">
                            {group.matches.map((match, i) => (
                              <button type="button"
                                key={i}
                                onClick={() => navigate({ to: "/help/$topic", params: { topic: match.topic }, hash: match.sectionSlug })}
                                className="block w-full text-left rounded-lg border p-3 hover:bg-muted/50 transition-colors"
                              >
                                <div className="text-sm font-medium mb-0.5">
                                  {match.sectionHeading}
                                </div>
                                <div className="text-xs text-muted-foreground line-clamp-2">
                                  {match.snippet}
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </main>
        </Sheet>
      </div>
    </div>
  )
}

function groupResults(results: ReturnType<typeof searchHelpContent>) {
  const groups: { topic: string; topicTitle: string; matches: typeof results }[] = []
  const seen = new Set<string>()
  for (const r of results) {
    if (!seen.has(r.topic)) {
      seen.add(r.topic)
      groups.push({ topic: r.topic, topicTitle: r.topicTitle, matches: [] })
    }
    groups[groups.length - 1].matches.push(r)
  }
  return groups
}
