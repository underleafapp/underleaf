import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { Search, ArrowRight, Book, FileText, Keyboard, HelpCircle, Lightbulb, Sun, Moon, Monitor, LogIn, ChevronDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { guides } from "@/lib/help-content"
import { searchHelpContent } from "@/lib/help-search"
import { useState, useMemo } from "react"
import { useAuth } from "@/lib/auth"
import { useTheme } from "@/lib/theme-provider"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"

export const Route = createFileRoute("/help/")({
  component: HelpPage,
})

const guideIcons: Record<string, typeof Book> = {
  "getting-started": Book,
  "block-types": FileText,
  "keyboard-shortcuts": Keyboard,
  tips: Lightbulb,
  about: HelpCircle,
}

function HelpPage() {
  const navigate = useNavigate()
  const { user, signOut } = useAuth()
  const { theme, setTheme } = useTheme()
  const [query, setQuery] = useState("")
  const [sidebarSearch, setSidebarSearch] = useState("")
  const results = useMemo(() => searchHelpContent(query), [query])
  const hasQuery = query.trim().length > 0

  const matchingGuides = useMemo(
    () => guides.filter((g) => {
      const q = query.toLowerCase().trim()
      if (!q) return true
      return g.title.toLowerCase().includes(q) || g.description.toLowerCase().includes(q)
    }),
    [query],
  )

  const sidebarGuides = useMemo(
    () => guides.filter((g) => {
      const q = sidebarSearch.toLowerCase().trim()
      if (!q) return true
      return g.title.toLowerCase().includes(q) || g.description.toLowerCase().includes(q)
    }),
    [sidebarSearch],
  )

  return (
    <div className="flex flex-col h-dvh overflow-hidden overscroll-none bg-muted dark:bg-card">
      <div className="flex flex-1 min-h-0 relative">
        <aside className="hidden md:flex flex-col shrink-0 w-80 bg-muted dark:bg-card">
          <div className="flex items-center gap-2 px-4 h-12 shrink-0 border-b border-border/40">
            <img src="/underleaf-icon.png" alt="Underleaf" className="h-5" />
            <span className="text-sm font-medium tracking-tight">Underleaf</span>
          </div>

          <div className="px-3 pt-3 pb-2 shrink-0">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
              <Input
                value={sidebarSearch}
                onChange={(e) => setSidebarSearch(e.target.value)}
                placeholder="Search guides..."
                className="h-8.5 pl-8 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto space-y-0.5 px-2 pt-1">
            {sidebarGuides.map((guide) => {
              const Icon = guideIcons[guide.slug]
              return (
                <button
                  key={guide.slug}
                  onClick={() => navigate({ to: "/help/$topic", params: { topic: guide.slug } })}
                  className="group flex w-full items-center gap-3 px-5 py-3 rounded-lg transition-colors cursor-pointer text-left hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60"
                >
                  {Icon && <Icon className="size-4 text-muted-foreground shrink-0" />}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{guide.title}</p>
                    <p className="text-xs text-muted-foreground/70 truncate">{guide.description}</p>
                  </div>
                </button>
              )
            })}
          </div>

          <div className="shrink-0 border-t border-border/40 p-3">
            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger className="w-full flex items-center gap-3 px-1 py-1.5 rounded-lg hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60 cursor-pointer transition-colors group text-left">
                  <Avatar className="size-8 shrink-0">
                    {user.avatar_url ? (
                      <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
                    ) : (
                      <AvatarFallback className="text-xs">
                        {(user.name ?? user.email).charAt(0).toUpperCase()}
                      </AvatarFallback>
                    )}
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{user.name ?? "User"}</p>
                    <p className="text-xs text-muted-foreground/70 truncate">{user.email}</p>
                  </div>
                  <ChevronDown className="size-4 text-muted-foreground/40 shrink-0" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="right" className="w-48">
                  <div className="px-2 py-1.5 text-xs text-muted-foreground font-medium">Theme</div>
                  {([
                    { value: "light", label: "Light", icon: Sun },
                    { value: "dark", label: "Dark", icon: Moon },
                    { value: "system", label: "System", icon: Monitor },
                  ] as const).map(({ value, label, icon: Icon }) => (
                    <DropdownMenuItem key={value} onClick={() => setTheme(value)} className="gap-2">
                      <Icon className={cn("size-4", theme === value && "text-primary")} />
                      <span className={cn(theme === value && "font-medium")}>{label}</span>
                      {theme === value && <span className="ml-auto text-primary">✓</span>}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={async () => {
                      await signOut()
                      window.location.reload()
                    }}
                    className="gap-2 text-destructive focus:text-destructive"
                  >
                    <LogIn className="size-4 rotate-180" />
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs w-full"
                onClick={() => (window.location.href = "/api/auth/google")}
              >
                <LogIn className="size-3.5" />
                Sign in
              </Button>
            )}
          </div>
        </aside>

        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background rounded-2xl mb-3 mr-3 mt-3">
          <div className="flex items-center justify-between px-6 py-3 shrink-0 border-b border-border/50">
            <div>
              <h1 className="text-lg font-semibold tracking-tight">Help Center</h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                {guides.length} guides to help you get started
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative w-full max-w-56">
                <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <Input
                  placeholder="Search guides..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="pl-8 h-8.5 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40"
                />
              </div>
              <Button variant="outline" size="sm" className="rounded-full h-8.5 text-xs" onClick={() => window.open("/new", "_self")}>
                Home
              </Button>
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
                        <button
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
                          <ArrowRight className="size-4 text-muted-foreground/40 shrink-0" />
                        </button>
                      )
                    })}
                  </div>

                  <div className="mt-10 border-t border-border/40 pt-8">
                    <h3 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-4">Quick tips</h3>
                    <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">N</kbd>
                        <span>New draft</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">?</kbd>
                        <span>Help center</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">⏎</kbd>
                        <span>Compile PDF</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">⇧⏎</kbd>
                        <span>Download PDF</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">H</kbd>
                        <span>Version history</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <kbd className="inline-flex items-center rounded-md border bg-muted px-1.5 py-0.5 text-xs font-mono shrink-0">Z</kbd>
                        <span>Undo / Redo</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-10 flex items-center justify-center gap-4 text-xs text-muted-foreground border-t border-border/40 pt-6">
                    <span>© {new Date().getFullYear()} Underleaf</span>
                    <span className="text-muted-foreground/30">·</span>
                    <button onClick={() => window.open("/privacy", "_self")} className="hover:text-foreground transition-colors">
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
                            <button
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
                          <button
                            onClick={() => navigate({ to: "/help/$topic", params: { topic: group.topic } })}
                            className="block text-sm font-semibold text-primary hover:underline mb-1"
                          >
                            {group.topicTitle}
                          </button>
                          <div className="space-y-1">
                            {group.matches.map((match, i) => (
                              <button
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
