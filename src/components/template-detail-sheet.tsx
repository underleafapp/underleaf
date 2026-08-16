import type { ReactNode } from "react"
import type { TemplateDefinition, InitialBlock } from "@/types/template"
import { cn } from "@/lib/utils"
import { icons, labels, blockColors } from "@/components/sortable-block"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CaretUpIcon, BookIcon, FileTextIcon, CodeSimpleIcon, NotePencilIcon, SquaresFourIcon } from "@phosphor-icons/react"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet"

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

interface TemplateDetailSheetProps {
  template: TemplateDefinition | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onUse: (template: TemplateDefinition) => void
  onUpvote?: (template: TemplateDefinition) => void
  hasUpvoted?: boolean
}

function renderBlockIcon(type: string, showBlockIconColors: boolean): ReactNode {
  const Icon = icons[type as keyof typeof icons] ?? FileTextIcon
  return <Icon className={cn("size-3.5", showBlockIconColors ? (blockColors[type as keyof typeof blockColors] ?? "text-muted-foreground") : "text-muted-foreground")} />
}

function getBlockName(block: InitialBlock): string {
  return block.name || labels[block.type as keyof typeof labels] || block.type
}

function getBlockVariant(block: InitialBlock): string | undefined {
  const data = block.overrides as Record<string, unknown> | undefined
  return data?.variant as string | undefined
}

export function TemplateDetailSheet({
  template,
  open,
  onOpenChange,
  onUse,
  onUpvote,
  hasUpvoted,
}: TemplateDetailSheetProps) {
  if (!template) return null

  const showBlockIconColors = useEditorUIStore((s) => s.showBlockIconColors)
  const Icon = categoryIcons[template.category] || BookIcon

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="sm:max-w-md w-full p-0 gap-0">
        <div className="flex flex-col h-full overflow-hidden">
          <SheetHeader className="p-5 pb-4 shrink-0 border-b border-border/40">
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-muted/60 dark:bg-muted/20 flex items-center justify-center shrink-0">
                <Icon className="size-5 text-muted-foreground" />
              </div>
              <div className="min-w-0 flex-1">
                <SheetTitle className="text-base truncate">{template.name}</SheetTitle>
                <SheetDescription className="text-xs mt-0.5 line-clamp-2">
                  {template.description}
                </SheetDescription>
              </div>
            </div>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="text-xs px-2 py-0.5 font-normal">
                {categoryLabels[template.category] || template.category}
              </Badge>
              {template.tags && template.tags.length > 0 && template.tags.slice(0, 3).map((tag) => (
                <Badge key={tag} variant="outline" className="text-[10px] px-1.5 py-0 font-normal text-muted-foreground">
                  {tag}
                </Badge>
              ))}
              <span className="text-xs text-muted-foreground/50 ml-auto">
                {template.initialBlocks.length} block{template.initialBlocks.length !== 1 ? "s" : ""}
              </span>
            </div>

            {template.author && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground/70">
                {template.author.avatar && (
                  <img
                    src={template.author.avatar}
                    alt=""
                    className="size-5 rounded-full"
                  />
                )}
                <span>by {template.author.name}</span>
                {template.usageCount !== undefined && template.usageCount > 0 && (
                  <span className="text-muted-foreground/40">&middot; Used by {template.usageCount} users</span>
                )}
              </div>
            )}

            <div className="space-y-2">
              <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Blocks
              </h4>
              <div className="space-y-1">
                {template.initialBlocks.map((block, i) => (
                  <div
                    key={`${block.type}-${i}`}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-lg bg-muted/30 dark:bg-muted/10"
                  >
                    {renderBlockIcon(block.type, showBlockIconColors)}
                    <span className="text-sm flex-1 truncate">{getBlockName(block)}</span>
                    {getBlockVariant(block) && (
                      <span className="text-[10px] text-muted-foreground/50 capitalize">
                        {getBlockVariant(block)}
                      </span>
                    )}
                  </div>
                ))}
                {template.initialBlocks.length === 0 && (
                  <p className="text-xs text-muted-foreground/50 italic px-1">
                    Empty document, no blocks
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="shrink-0 border-t border-border/40 p-4 flex items-center gap-2">
            <Button
              variant="default"
              size="sm"
              className="flex-1 gap-1.5"
              onClick={() => onUse(template)}
            >
              Use this template
            </Button>
            {onUpvote && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                data-active={hasUpvoted ? true : undefined}
                onClick={() => onUpvote(template)}
              >
                <CaretUpIcon className="size-3.5" weight={hasUpvoted ? "fill" : "regular"} />
                {template.upvotes ?? 0}
              </Button>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
