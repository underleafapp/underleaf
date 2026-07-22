import { useState, useMemo } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Book, FileText, Code2, FilePenLine, LayoutTemplate } from "lucide-react"
import { getBuiltInTemplates } from "@/lib/template-registry"
import type { TemplateDefinition } from "@/types/template"

const categoryIcons: Record<string, typeof Book> = {
  blank: FilePenLine,
  academic: Book,
  report: FileText,
  technical: Code2,
  custom: LayoutTemplate,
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
  customTemplates?: TemplateDefinition[]
}

export function TemplatePicker({ open, onOpenChange, onSelect, customTemplates }: TemplatePickerProps) {
  const builtIn = useMemo(() => getBuiltInTemplates(), [])
  const allTemplates = useMemo(() => {
    if (!customTemplates?.length) return builtIn
    const existingIds = new Set(builtIn.map(t => t.id))
    return [...builtIn, ...customTemplates.filter(t => !existingIds.has(t.id))]
  }, [builtIn, customTemplates])

  const categories = useMemo(() => {
    const cats = new Set(allTemplates.map(t => t.category))
    return ["all", ...cats]
  }, [allTemplates])

  const [activeCategory, setActiveCategory] = useState("all")

  const filtered = useMemo(() => {
    if (activeCategory === "all") return allTemplates
    return allTemplates.filter(t => t.category === activeCategory)
  }, [allTemplates, activeCategory])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col p-0 gap-0">
        <DialogHeader className="p-4 pb-3 border-b shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <LayoutTemplate className="size-4" />
            New from Template
          </DialogTitle>
          <DialogDescription>
            Choose a template to start your document with pre-filled content and styles.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={activeCategory} onValueChange={setActiveCategory} className="flex flex-col flex-1 min-h-0">
          <div className="px-4 pt-2 pb-0 shrink-0">
            <TabsList className="w-full justify-start">
              {categories.map(cat => (
                <TabsTrigger key={cat} value={cat} className="capitalize">
                  {cat === "all" ? "All" : categoryLabels[cat] || cat}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          <TabsContent value={activeCategory} className="flex-1 min-h-0 p-0 m-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-4 overflow-y-auto">
                {filtered.map(template => {
                  const Icon = categoryIcons[template.category] || LayoutTemplate
                  return (
                    <button
                      key={template.id}
                      onClick={() => {
                        onSelect(template)
                        onOpenChange(false)
                      }}
                      className="flex items-start gap-3 rounded-lg border border-border/50 p-3 text-left hover:bg-muted/50 hover:border-border transition-all group cursor-pointer"
                    >
                      <div className="size-9 rounded-md bg-muted flex items-center justify-center shrink-0 mt-0.5">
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
                  )
                })}
              </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
