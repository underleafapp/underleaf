import { useEffect, useMemo, useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { BookIcon, FileTextIcon, CodeSimpleIcon, NotePencilIcon, SquaresFourIcon, TrashIcon, MagnifyingGlassIcon } from "@phosphor-icons/react"
import { getBuiltInTemplates } from "@/lib/template-registry"
import { createFuzzyIndex, filterWithFallback } from "@/lib/fuzzy-search"
import type { TemplateDefinition } from "@/types/template"

const categoryIcons: Record<string, typeof BookIcon> = {
  blank: NotePencilIcon,
  academic: BookIcon,
  report: FileTextIcon,
  technical: CodeSimpleIcon,
  custom: SquaresFourIcon,
}

const categoryLabels: Record<string, string> = {
  blank: "Blank",
  academic: "Academic",
  report: "Report",
  technical: "Technical",
  custom: "Custom",
}

interface TemplatePickerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (template: TemplateDefinition) => void
  onDeleteCustom?: (template: TemplateDefinition) => void
  customTemplates?: TemplateDefinition[]
}

export function TemplatePicker({ open, onOpenChange, onSelect, onDeleteCustom, customTemplates }: TemplatePickerProps) {
  const [activeCategory, setActiveCategory] = useState("all")
  const [search, setSearch] = useState("")

  useEffect(() => {
    if (!open) setSearch("")
  }, [open])

  const allTemplates = useMemo(() => {
    const builtIn = getBuiltInTemplates()
    if (!customTemplates?.length) return builtIn
    const existingIds = new Set(builtIn.map(t => t.id))
    return [...builtIn, ...customTemplates.filter(t => !existingIds.has(t.id))]
  }, [customTemplates])

  const categories = useMemo(() => {
    const cats = new Set(allTemplates.map(t => t.category))
    return ["all", ...cats]
  }, [allTemplates])

  const byCategory = useMemo(() => {
    if (activeCategory === "all") return allTemplates
    return allTemplates.filter(t => t.category === activeCategory)
  }, [activeCategory, allTemplates])

  const filtered = useMemo(
    () => filterWithFallback(
      byCategory,
      createFuzzyIndex(byCategory, ["name", "description", "category"]),
      search,
      (t) => [t.name, t.description, t.category],
    ),
    [byCategory, search],
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[85vh] flex flex-col p-0 gap-0 rounded-2xl">
        <DialogHeader className="p-5 pb-3 shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <SquaresFourIcon className="size-4" />
            New from Template
          </DialogTitle>
          <DialogDescription>
            Choose a template to start your document with pre-filled content and styles.
          </DialogDescription>
          <div className="relative mt-4">
            <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search templates..."
              aria-label="Search templates"
              className="pl-9 h-9 rounded-full bg-muted/50"
            />
          </div>
        </DialogHeader>

        <Tabs value={activeCategory} onValueChange={setActiveCategory} className="flex flex-col flex-1 min-h-0">
          <div className="px-5 pb-3 shrink-0 overflow-x-auto scrollbar-none">
            <TabsList className="h-9 rounded-full p-0 bg-neutral-200/50 dark:bg-neutral-800/60 border-none shadow-none flex w-max min-w-full justify-start">
              {categories.map(cat => (
                <TabsTrigger key={cat} value={cat} className="h-full rounded-full px-3.5 text-xs font-medium border-none shadow-none data-active:bg-white dark:data-active:bg-neutral-700 data-active:text-foreground data-active:shadow-sm transition-all duration-200 capitalize shrink-0">
                  {cat === "all" ? "All" : categoryLabels[cat] || cat}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          <TabsContent value={activeCategory} className="flex-1 min-h-0 p-0 m-0">
              {filtered.length === 0 ? (
                <div className="flex-1 min-h-0 p-5 pt-0 text-sm text-muted-foreground">
                  No templates match your search.
                </div>
              ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-5 pt-0 overflow-y-auto">
                {filtered.map(template => {
                  const Icon = categoryIcons[template.category] || SquaresFourIcon
                  return (
                    <div
                      key={template.id}
                      className="group relative rounded-2xl bg-muted/30 dark:bg-muted/10 p-4 hover:bg-muted/60 dark:hover:bg-muted/30 transition-all cursor-pointer"
                    >
                      <button type="button"
                        onClick={() => {
                          onSelect(template)
                          onOpenChange(false)
                        }}
                        className="flex items-start gap-3 w-full text-left"
                      >
                        <div className="size-10 rounded-xl bg-muted/60 dark:bg-muted/30 flex items-center justify-center shrink-0 mt-0.5 group-hover:bg-background/50 transition-colors">
                          <Icon className="size-4 text-muted-foreground" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium group-hover:text-foreground transition-colors">
                            {template.name}
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                            {template.description}
                          </div>
                          <div className="flex items-center gap-2 mt-1.5">
                            <span className="text-[10px] uppercase tracking-wider text-muted-foreground/60 font-medium">
                              {template.category}
                            </span>
                            {template.initialBlocks.length > 0 && (
                              <span className="text-[10px] text-muted-foreground/40">
                                {template.initialBlocks.length} block{template.initialBlocks.length !== 1 ? "s" : ""}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                      {template.category === "custom" && onDeleteCustom && (
                        <button type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            onDeleteCustom(template)
                          }}
                          className="absolute top-3 right-3 size-7 rounded-xl flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-destructive/10 hover:text-destructive transition-all"
                          title="Delete template"
                        >
                          <TrashIcon className="size-3.5" />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
              )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
