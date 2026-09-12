import { createFileRoute, useParams, useNavigate } from "@tanstack/react-router"
import { MagnifyingGlassIcon, XIcon, CaretRightIcon, BookIcon, FileTextIcon, KeyboardIcon, QuestionIcon, LightbulbIcon, ListIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent } from "@/components/ui/sheet"
import { AppSidebar } from "@/features/navigation/app-sidebar"
import { modDisplay } from "@/lib/platform"
import { guideContent, guides, type ContentBlock } from "@/lib/help-content"
import { slugify } from "@/lib/help-search"
import { useState } from "react"
import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/help/$topic")({
  component: HelpTopicPage,
})

const guideIcons: Record<string, typeof BookIcon> = {
  "getting-started": BookIcon,
  "node-types": FileTextIcon,
  "keyboard-shortcuts": KeyboardIcon,
  tips: LightbulbIcon,
  about: QuestionIcon,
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
    case "callout":
      return (
        <div
          key={i}
          className={cn(
            "p-4 rounded-xl border text-sm leading-relaxed",
            block.variant === "tip" && "bg-emerald-50/50 border-emerald-200/60 text-emerald-950 dark:bg-emerald-950/20 dark:border-emerald-800/40 dark:text-emerald-200",
            block.variant === "warning" && "bg-amber-50/50 border-amber-200/60 text-amber-950 dark:bg-amber-950/20 dark:border-amber-800/40 dark:text-amber-200",
            (!block.variant || block.variant === "info") && "bg-blue-50/50 border-blue-200/60 text-blue-950 dark:bg-blue-950/20 dark:border-blue-800/40 dark:text-blue-200"
          )}
        >
          {block.text}
        </div>
      )
    case "shortcut-table":
      return (
        <div key={i} className="rounded-xl border border-border/60 overflow-hidden">
          <table className="w-full text-xs">
            <tbody className="divide-y divide-border/40">
              {block.shortcuts.map((s, j) => (
                <tr key={j} className="hover:bg-muted/30 transition-colors">
                  <td className="px-3.5 py-2 font-mono text-muted-foreground">{modDisplay(s.keys)}</td>
                  <td className="px-3.5 py-2 text-foreground/80">{s.action}</td>
                  {s.context && <td className="px-3.5 py-2 text-muted-foreground/60">{s.context}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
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
    case "callout":
      return block.text
    case "shortcut-table":
      return block.shortcuts.map((s) => `${s.keys} ${s.action} ${s.context || ""}`).join(" ")
  }
}

function HelpTopicPage() {
  const { topic } = useParams({ from: "/help/$topic" })
  const navigate = useNavigate()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")

  const content = guideContent[topic]

  if (!content) {
    return (
      <div className="flex flex-col h-dvh overflow-hidden items-center justify-center p-6 text-center">
        <h1 className="text-xl font-bold mb-2">Guide not found</h1>
        <p className="text-sm text-muted-foreground mb-4">
          The requested help guide does not exist.
        </p>
        <Button onClick={() => navigate({ to: "/help" })}>Back to Help Center</Button>
      </div>
    )
  }

  const filteredSections = (() => {
    if (!searchQuery.trim()) return null
    const q = searchQuery.toLowerCase().trim()
    return content.sections.filter((section) => {
      if (section.heading.toLowerCase().includes(q)) return true
      return section.content.some((block) => {
        const text = extractText(block)
        return text.toLowerCase().includes(q)
      })
    })
  })()

  const renderGuideNav = () => (
    guides.map((guide) => {
      const Icon = guideIcons[guide.slug]
      const isActive = guide.slug === topic
      return (
        <button type="button"
          key={guide.slug}
          onClick={() => {
            setSheetOpen(false)
            navigate({ to: "/help/$topic", params: { topic: guide.slug } })
          }}
          className={cn(
            "group flex w-full items-center gap-3 px-5 py-3 rounded-lg transition-colors cursor-pointer text-left mac-sb-row",
            isActive
              ? "bg-neutral-200/60 dark:bg-neutral-800/70 mac-sb-row-active"
              : "hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60"
          )}
        >
          {Icon && <Icon className={cn("size-4 shrink-0 mac-sb-icon", isActive ? "text-primary" : "text-muted-foreground")} />}
          <div className="flex-1 min-w-0">
            <p className={cn("text-sm truncate", isActive ? "font-semibold" : "font-medium")}>{guide.title}</p>
            <p className="text-xs text-muted-foreground/70 truncate">{guide.description}</p>
          </div>
        </button>
      )
    })
  )

  const sectionsToRender = filteredSections ?? content.sections

  return (
    <div className="flex flex-col h-dvh overflow-hidden overscroll-none bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
      <div className="flex flex-1 min-h-0 relative">
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <aside className="hidden md:flex flex-col shrink-0 w-80 mac:w-[260px] bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent mac:border-r mac:border-border/60">
            <AppSidebar onClose={() => setSheetOpen(false)}>
              {renderGuideNav()}
            </AppSidebar>
          </aside>

          <SheetContent side="left" className="w-80 p-0" showCloseButton={false}>
            <AppSidebar onClose={() => setSheetOpen(false)}>
              {renderGuideNav()}
            </AppSidebar>
          </SheetContent>

          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background rounded-none md:rounded-2xl m-0 md:mb-3 md:mr-3 md:mt-3 border border-border/40 shadow-xs mac:rounded-none mac:mb-0 mac:mr-0 mac:mt-0">
            <div className="flex items-center justify-between px-4 md:px-6 py-3 shrink-0 border-b border-border/50 min-h-14 gap-2">
              <div className="flex items-center gap-1.5 text-xs sm:text-sm text-muted-foreground min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setSheetOpen(true)}
                  className="md:hidden size-8 flex items-center justify-center rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors text-foreground/70 -ml-1 shrink-0 cursor-pointer"
                  aria-label="Open navigation"
                >
                  <ListIcon className="size-5" />
                </button>
                <button type="button" onClick={() => navigate({ to: "/help" })} className="hover:text-foreground shrink-0 font-medium">
                  Help Center
                </button>
                <CaretRightIcon className="size-3 shrink-0 mx-0.5 text-muted-foreground/50" />
                <span className="text-foreground font-medium truncate max-w-[120px] sm:max-w-[200px] md:max-w-none">{content.title}</span>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <div className="relative w-full max-w-32 xs:max-w-40 sm:max-w-56">
                  <MagnifyingGlassIcon className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    placeholder="Search guide..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-8 h-8.5 text-xs rounded-full border-none bg-input/40 dark:bg-neutral-800/80 shadow-none focus-visible:ring-1 focus-visible:ring-ring/40 mac-sb-search"
                  />
                  {searchQuery && (
                    <button type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    >
                      <XIcon weight="regular" className="size-3" />
                    </button>
                  )}
                </div>
                <Button variant="outline" size="sm" className="rounded-full h-8.5 text-xs hidden sm:inline-flex" onClick={() => navigate({ to: "/help" })}>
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
        </Sheet>
      </div>
    </div>
  )
}
