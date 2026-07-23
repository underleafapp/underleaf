import { createFileRoute, useParams } from "@tanstack/react-router"
import { Search, X, ArrowLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { modDisplay } from "@/lib/platform"
import { guideContent, type ContentBlock } from "@/lib/help-content"
import { slugify } from "@/lib/help-search"
import { useState, useMemo } from "react"
import type { ReactNode } from "react"

export const Route = createFileRoute("/help/$topic")({
  component: HelpTopicPage,
})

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
  const [searchQuery, setSearchQuery] = useState("")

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

  if (!content) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-semibold mb-2">Guide not found</h2>
          <p className="text-muted-foreground mb-4">The guide you're looking for doesn't exist.</p>
          <Button variant="outline" onClick={() => window.open("/help", "_self")}>
            Back to Help Center
          </Button>
        </div>
      </div>
    )
  }

  const sectionsToRender = filteredSections ?? content.sections

  return (
    <div className="h-screen bg-background flex flex-col">
      <header className="border-b shrink-0">
        <div className="px-2 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 text-sm text-muted-foreground min-w-0 shrink-0">
              <Button variant="ghost" size="icon-xs" onClick={() => window.open("/help", "_self")}>
                <ArrowLeft className="size-4" />
              </Button>
              <button onClick={() => window.open("/help", "_self")} className="hover:text-foreground shrink-0">
                Help Center
              </button>
              <ChevronRight className="size-3 shrink-0" />
              <span className="text-foreground font-medium truncate">{content.title}</span>
            </div>
          <div className="flex items-center gap-2 min-w-0 flex-1 justify-end">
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
            <Button variant="outline" size="sm" onClick={() => window.open("/new", "_self")}>
              Home
            </Button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        <main className="flex-1 overflow-y-auto min-w-0">
          <div className="max-w-3xl mx-auto px-4 md:px-8 py-8 pb-24">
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
        </main>
      </div>
    </div>
  )
}
