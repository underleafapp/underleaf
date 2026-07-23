import { createFileRoute, useParams, useNavigate } from "@tanstack/react-router"
import { Search, X, ChevronRight, Book, FileText, Keyboard, HelpCircle, Lightbulb, Sun, Moon, Monitor, LogIn, ChevronDown } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { modDisplay } from "@/lib/platform"
import { guideContent, guides, type ContentBlock } from "@/lib/help-content"
import { slugify } from "@/lib/help-search"
import { useState, useMemo } from "react"
import type { ReactNode } from "react"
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

export const Route = createFileRoute("/help/$topic")({
  component: HelpTopicPage,
})

const guideIcons: Record<string, typeof Book> = {
  "getting-started": Book,
  "block-types": FileText,
  "keyboard-shortcuts": Keyboard,
  tips: Lightbulb,
  about: HelpCircle,
}

function renderBlock(block: ContentBlock, i: number): ReactNode {
  switch (block.type) {
    case "p":
      return (
        <p key={i} className="text-sm text-muted-foreground leading-relaxed">
          {block.text}
        </p>
      )
    case "ul":
      return (
        <ul key={i} className="space-y-1.5">
          {block.items.map((item, j) => (
            <li key={j} className="text-sm text-muted-foreground leading-relaxed flex items-start gap-2">
              <span className="text-muted-foreground/40 mt-1 shrink-0">{"\u2022"}</span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )
    case "kbd-list":
      return (
        <div key={i} className="space-y-1.5">
          {block.items.map((item, j) => (
            <div key={j} className="flex items-center gap-2 text-sm text-muted-foreground leading-relaxed">
              <kbd className="inline-flex items-center gap-1 rounded-md border bg-muted px-2 py-0.5 text-xs font-mono shrink-0">
                {modDisplay(item.key)}
              </kbd>
              <span>{item.desc}</span>
            </div>
          ))}
        </div>
      )
    case "badges":
      return (
        <div key={i} className="flex flex-wrap gap-1.5">
          {block.items.map((item, j) => (
            <Badge key={j} variant="secondary" className="text-xs">
              {item}
            </Badge>
          ))}
        </div>
      )
    case "separator":
      return <Separator key={i} className="my-2" />
  }
}

function extractText(block: ContentBlock): string {
  switch (block.type) {
    case "p":
      return block.text
    case "ul":
      return block.items.join(" ")
    case "kbd-list":
      return block.items.map((i) => `${i.key} ${i.desc}`).join(" ")
    case "badges":
      return block.items.join(" ")
    case "separator":
      return ""
  }
}

function HelpTopicPage() {
  const { topic } = useParams({ from: "/help/$topic" })
  const navigate = useNavigate()
  const { user, signOut } = useAuth()
  const { theme, setTheme } = useTheme()
  const [searchQuery, setSearchQuery] = useState("")
  const [sidebarSearch, setSidebarSearch] = useState("")

  const content = guideContent[topic]

  const filteredSections = useMemo(() => {
    if (!searchQuery.trim()) return null
    const q = searchQuery.toLowerCase().trim()
    return content?.sections.filter((section) => {
      if (section.heading.toLowerCase().includes(q)) return true
      return section.content.some((block) => {
        const text = extractText(block)
        return text.toLowerCase().includes(q)
      })
    }) ?? []
  }, [content, searchQuery])

  const sidebarGuides = useMemo(
    () => guides.filter((g) => {
      const q = sidebarSearch.toLowerCase().trim()
      if (!q) return true
      return g.title.toLowerCase().includes(q) || g.description.toLowerCase().includes(q)
    }),
    [sidebarSearch],
  )

  if (!content) {
    return (
      <div className="flex flex-col h-dvh overflow-hidden overscroll-none bg-muted dark:bg-card">
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <h2 className="text-xl font-semibold mb-2">Guide not found</h2>
            <p className="text-muted-foreground mb-4">The guide you're looking for doesn't exist.</p>
            <Button variant="outline" onClick={() => window.open("/help", "_self")}>
              Back to Help Center
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const sectionsToRender = filteredSections ?? content.sections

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
              const isActive = guide.slug === topic
              return (
                <button
                  key={guide.slug}
                  onClick={() => navigate({ to: "/help/$topic", params: { topic: guide.slug } })}
                  className={cn(
                    "group flex w-full items-center gap-3 px-5 py-3 rounded-lg transition-colors cursor-pointer text-left",
                    isActive
                      ? "bg-neutral-200/60 dark:bg-neutral-800/70"
                      : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60"
                  )}
                >
                  {Icon && <Icon className={cn("size-4 shrink-0", isActive ? "text-primary" : "text-muted-foreground")} />}
                  <div className="flex-1 min-w-0">
                    <p className={cn("text-sm truncate", isActive ? "font-semibold" : "font-medium")}>{guide.title}</p>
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
          <div className="flex items-center justify-between px-6 py-3 shrink-0 border-b border-border/50 min-h-14">
            <div className="flex items-center gap-1 text-sm text-muted-foreground min-w-0">
              <button onClick={() => navigate({ to: "/help" })} className="hover:text-foreground shrink-0">
                Help Center
              </button>
              <ChevronRight className="size-3 shrink-0 mx-1" />
              <span className="text-foreground font-medium truncate">{content.title}</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative w-full max-w-56">
                <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <Input
                  placeholder="Search in this guide..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8 h-8.5 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                )}
              </div>
              <Button variant="outline" size="sm" className="rounded-full h-8.5 text-xs" onClick={() => navigate({ to: "/help" })}>
                All guides
              </Button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto min-w-0">
            <div className="px-4 md:px-8 py-8 pb-24 max-w-3xl">
              <h1 className="text-2xl font-bold mb-8">{content.title}</h1>
              {sectionsToRender.length > 0 ? (
                <div className="space-y-8">
                  {sectionsToRender.map((section, i) => (
                    <section key={i} id={slugify(section.heading)}>
                      <h2 className="text-lg font-semibold mb-3">{section.heading}</h2>
                      <div className="space-y-3">
                        {section.content.map((block, j) => renderBlock(block, j))}
                      </div>
                    </section>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No sections match &ldquo;{searchQuery}&rdquo;.
                </p>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}
