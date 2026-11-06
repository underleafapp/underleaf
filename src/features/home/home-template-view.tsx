import { CaretDownIcon, MagnifyingGlassIcon, SquaresFourIcon, XIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { TemplateCard, TemplateCardSkeleton } from "@/components/template-card"
import { cn } from "@/lib/utils"
import type { TemplateDefinition } from "@/types/template"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

export type MarketplaceSort = "top" | "upvotes" | "usage" | "newest" | "name"
export type MarketplaceCategory = "all" | "academic" | "technical" | "report" | "blank" | "custom"

const MARKET_SORT_OPTIONS: readonly MarketplaceSort[] = ["top", "upvotes", "usage", "newest", "name"]
const MARKET_SORT_LABELS: Record<MarketplaceSort, string> = {
  top: "Top",
  upvotes: "Most Upvoted",
  usage: "Most Used",
  newest: "Newest",
  name: "Name",
}
const CATEGORY_FILTERS = ["all", "academic", "technical", "report", "blank", "custom"] as const
const CATEGORY_LABELS: Record<(typeof CATEGORY_FILTERS)[number], string> = {
  all: "All",
  blank: "Blank",
  academic: "Academic",
  report: "Report",
  technical: "Technical",
  custom: "Custom",
}

export interface HomeTemplateViewProps {
  templates: TemplateDefinition[]
  loading: boolean
  error: string | null
  cursor: string | null
  search: string
  category: MarketplaceCategory
  sort: MarketplaceSort
  upvotingIds: ReadonlySet<string>
  onSortChange: (sort: MarketplaceSort) => void
  onSearchChange: (search: string) => void
  onSearch: (event: React.FormEvent) => void
  onClearSearch: () => void
  onCategoryChange: (category: MarketplaceCategory) => void
  onRetry: () => void
  onLoadMore: () => void
  onUse: (template: TemplateDefinition) => void
  onPreview: (template: TemplateDefinition) => void
  onUpvote: (template: TemplateDefinition) => void
}

export function HomeTemplateView({
  templates,
  loading,
  error,
  cursor,
  search,
  category,
  sort,
  upvotingIds,
  onSortChange,
  onSearchChange,
  onSearch,
  onClearSearch,
  onCategoryChange,
  onRetry,
  onLoadMore,
  onUse,
  onPreview,
  onUpvote,
}: HomeTemplateViewProps) {
  return (
    <div className="pt-6 space-y-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm text-muted-foreground">Community templates</h2>
        <DropdownMenu>
          <DropdownMenuTrigger className="text-xs text-muted-foreground/60 hover:text-foreground flex items-center gap-1 transition-colors focus:outline-none">{MARKET_SORT_LABELS[sort]}<CaretDownIcon className="size-3" /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-36">{MARKET_SORT_OPTIONS.map((option) => <DropdownMenuItem key={option} onClick={() => onSortChange(option)} className="text-xs">{MARKET_SORT_LABELS[option]}{sort === option && <span className="ml-auto text-primary text-xs">✓</span>}</DropdownMenuItem>)}</DropdownMenuContent>
        </DropdownMenu>
      </div>
      <form onSubmit={onSearch} className="flex items-center gap-2">
        <div className="relative flex-1 max-w-sm">
          <MagnifyingGlassIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
          <Input value={search} onChange={(event) => onSearchChange(event.target.value)} placeholder="Search templates..." className="h-8.5 pl-8 text-xs rounded-full border border-input bg-background shadow-none" />
          {search && <button type="button" onClick={onClearSearch} className="absolute right-2 top-1/2 -translate-y-1/2 size-5 flex items-center justify-center text-muted-foreground hover:text-foreground"><XIcon className="size-3" /></button>}
        </div>
      </form>
      <div className="flex items-center gap-1.5 flex-wrap">{CATEGORY_FILTERS.map((value) => <button type="button" key={value} onClick={() => onCategoryChange(value)} className={cn("px-3 py-1 rounded-full text-xs font-medium transition-colors", category === value ? "bg-foreground text-background" : "bg-muted/50 text-muted-foreground hover:bg-muted/80")}>{CATEGORY_LABELS[value]}</button>)}</div>
      {loading && templates.length === 0 && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{Array.from({ length: 6 }).map((_, index) => <TemplateCardSkeleton key={index} />)}</div>}
      {error && <div className="flex flex-col items-center justify-center py-16 text-center"><p className="text-sm text-muted-foreground">{error}</p><Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>Try again</Button></div>}
      {!loading && !error && templates.length === 0 && <div className="flex flex-col items-center justify-center py-16 text-center"><SquaresFourIcon className="size-10 text-muted-foreground/30 mb-3" /><p className="text-sm text-muted-foreground">{search ? "No templates match your search" : "No templates in the marketplace yet"}</p><p className="text-xs text-muted-foreground/50 mt-1">{search ? "Try different keywords or filters" : "Be the first to publish one from the editor!"}</p></div>}
      {!loading && templates.length > 0 && <><div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">{templates.map((template) => <TemplateCard key={template.id} template={template} onUse={onUse} onPreview={onPreview} onUpvote={onUpvote} showUpvote isUpvoting={upvotingIds.has(template.id)} />)}</div>{cursor && <div className="flex justify-center pt-2 pb-4"><Button variant="outline" size="sm" className="text-xs rounded-full" onClick={onLoadMore} disabled={loading}>{loading ? "Loading..." : "Load more"}</Button></div>}</>}
    </div>
  )
}
