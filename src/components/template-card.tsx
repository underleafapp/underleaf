import { type ReactNode } from "react"
import type { TemplateDefinition } from "@/types/template"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CaretUpIcon, BookIcon, FileTextIcon, CodeSimpleIcon, NotePencilIcon, SquaresFourIcon } from "@phosphor-icons/react"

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

function getNodePreviewLabel(type: string, count: number): string {
  const label = type.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())
  if (count === 1) return label
  return `${label} \u00d7${count}`
}

function renderNodePreview(content: TemplateDefinition["content"]): ReactNode {
  const counts = new Map<string, number>()
  for (const node of content) {
    const rawType = typeof (node as Record<string, unknown>)?.type === "string"
      ? (node as Record<string, unknown>).type as string
      : (node as Record<string, unknown>)?.text !== undefined
        ? "text"
        : "block"
    counts.set(rawType, (counts.get(rawType) || 0) + 1)
  }
  const items = Array.from(counts.entries())

  if (items.length === 0) {
    return (
      <span className="text-xs text-muted-foreground/60 italic">
        Empty document
      </span>
    )
  }

  const maxPreview = 5
  const visible = items.slice(0, maxPreview)
  const remaining = items.length - maxPreview

  return (
    <div className="flex flex-wrap gap-1">
      {visible.map(([type, count]) => (
        <span
          key={type}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-muted/60 dark:bg-muted/20 text-[10px] font-medium text-muted-foreground/80 leading-tight"
        >
          {getNodePreviewLabel(type, count)}
        </span>
      ))}
      {remaining > 0 && (
        <span className="text-[10px] text-muted-foreground/40 px-1">
          +{remaining} more
        </span>
      )}
    </div>
  )
}

interface TemplateCardProps {
  template: TemplateDefinition
  onUse: (template: TemplateDefinition) => void
  onPreview: (template: TemplateDefinition) => void
  onUpvote?: (template: TemplateDefinition) => void
  showUpvote?: boolean
  isUpvoting?: boolean
}

export function TemplateCard({ template, onUse, onPreview, onUpvote, showUpvote, isUpvoting }: TemplateCardProps) {
  const Icon = categoryIcons[template.category] || BookIcon

  return (
    <div className="group relative flex flex-col rounded-2xl border border-border/50 bg-card hover:border-border/80 hover:shadow-sm transition-all cursor-pointer">
      <button type="button"
        onClick={() => onPreview(template)}
        className="flex flex-col items-start gap-2.5 p-4 text-left"
      >
        <div className="size-9 rounded-xl bg-muted/60 dark:bg-muted/20 flex items-center justify-center shrink-0">
          <Icon className="size-4 text-muted-foreground" />
        </div>

        <div className="min-w-0 space-y-1 w-full">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-medium leading-snug truncate">
              {template.name}
            </h3>
          </div>
          <p className="text-xs text-muted-foreground/70 line-clamp-2 leading-relaxed">
            {template.description}
          </p>
        </div>

        <div className="w-full space-y-1.5">
          {renderNodePreview(template.content)}

          <div className="flex items-center gap-2 pt-0.5">
            <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-4 font-normal">
              {categoryLabels[template.category] || template.category}
            </Badge>
            {template.author && (
              <span className="text-[10px] text-muted-foreground/50 truncate">
                by {template.author.name}
              </span>
            )}
          </div>
        </div>
      </button>

      <div className="flex items-center gap-1.5 px-4 pb-3 pt-0">
        <Button
          size="xs"
          variant="default"
          className="flex-1 text-xs h-7 rounded-lg"
          onClick={(e) => {
            e.stopPropagation()
            onUse(template)
          }}
        >
          Use template
        </Button>
        {showUpvote && onUpvote && (
          <Button
            size="icon-xs"
            variant="outline"
            className="size-7 rounded-lg"
            data-active={template.hasUpvoted ? true : undefined}
            disabled={isUpvoting}
            onClick={(e) => {
              e.stopPropagation()
              onUpvote(template)
            }}
          >
            <CaretUpIcon className="size-3.5" weight={template.hasUpvoted ? "fill" : "regular"} />
          </Button>
        )}
      </div>
    </div>
  )
}

export function TemplateCardSkeleton() {
  return (
    <div className="flex flex-col rounded-2xl border border-border/50 bg-card p-4 animate-pulse">
      <div className="size-9 rounded-xl bg-muted/40 mb-3" />
      <div className="h-4 w-3/4 bg-muted/40 rounded mb-2" />
      <div className="h-3 w-full bg-muted/30 rounded mb-1" />
      <div className="h-3 w-2/3 bg-muted/30 rounded mb-3" />
      <div className="flex gap-1 mb-3">
        <div className="h-5 w-16 bg-muted/30 rounded-md" />
        <div className="h-5 w-14 bg-muted/30 rounded-md" />
      </div>
      <div className="h-7 w-full bg-muted/30 rounded-lg" />
    </div>
  )
}
