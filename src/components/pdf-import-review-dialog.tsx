import { useMemo, useState } from "react"
import { Document, Page, pdfjs } from "react-pdf"
import {
  CodeIcon,
  FrameCornersIcon,
  GhostIcon,
  ImageSquareIcon,
  ListDashesIcon,
  MathOperationsIcon,
  MinusIcon,
  ParagraphIcon,
  QuotesIcon,
  SparkleIcon,
  TableIcon,
  TextHIcon,
} from "@phosphor-icons/react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils"
import type { ImportItem, PdfImportResult } from "@/lib/import-model"

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"

export interface PdfImportLimits {
  /** Block limit; undefined = unlimited. */
  blockLimit?: number
  /** Image limit; undefined = unlimited. */
  imageLimit?: number
}

interface PdfImportReviewDialogProps {
  open: boolean
  file: File
  result: PdfImportResult
  limits?: PdfImportLimits
  onCancel: () => void
  /** Apply the kept items as a new draft. */
  onNewDraft: (items: ImportItem[]) => void
  /** Append the kept items to the current document. Omit when not applicable. */
  onAppend?: (items: ImportItem[]) => void
}

const MAX_STRIPS = 60

const ITEM_LABELS: Record<ImportItem["kind"], string> = {
  heading: "Heading",
  paragraph: "Paragraph",
  list: "List",
  code: "Code",
  math: "Math",
  table: "Table",
  image: "Image",
  blockquote: "Quote",
  hr: "Divider",
  pagebreak: "Page Break",
}

const ENGINE_LABELS: Record<string, string> = {
  text: "Text extraction",
  vision: "AI reconstruction",
  blank: "Blank page",
  failed: "Not extracted",
}

function itemIcon(kind: ImportItem["kind"]) {
  switch (kind) {
    case "heading": return TextHIcon
    case "list": return ListDashesIcon
    case "code": return CodeIcon
    case "math": return MathOperationsIcon
    case "table": return TableIcon
    case "image": return ImageSquareIcon
    case "blockquote": return QuotesIcon
    case "hr": return MinusIcon
    case "pagebreak": return FrameCornersIcon
    default: return ParagraphIcon
  }
}

function itemPreview(item: ImportItem): string {
  switch (item.kind) {
    case "heading": return item.text
    case "paragraph": return item.text
    case "list": return `${item.items.length} item(s)${item.items[0] ? ` · ${item.items[0]}` : ""}`
    case "code": return item.code.split("\n")[0] ?? ""
    case "math": return item.expression
    case "table": return `${item.rows.length} row(s)${item.headers.length ? ` · ${item.headers.length} column(s)` : ""}`
    case "image": return item.caption || "Figure"
    case "blockquote": return item.text
    case "hr": return "Horizontal divider"
    case "pagebreak": return "Page break"
  }
}

function itemConfidenceLabel(confidence: ImportItem["confidence"]): string {
  switch (confidence) {
    case "high": return "High confidence"
    case "medium": return "Medium confidence"
    case "low": return "Check this"
  }
}

function confidenceTone(confidence: ImportItem["confidence"]): string {
  switch (confidence) {
    case "high": return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
    case "medium": return "bg-amber-500/10 text-amber-600 dark:text-amber-400"
    case "low": return "bg-red-500/10 text-red-600 dark:text-red-400"
  }
}

export function PdfImportReviewDialog({
  open,
  file,
  result,
  limits,
  onCancel,
  onNewDraft,
  onAppend,
}: PdfImportReviewDialogProps) {
  const [excluded, setExcluded] = useState<Set<number>>(new Set())

  // Reset the exclusion set when a new import is presented.
  const [presentedKey, setPresentedKey] = useState<string>("")
  const key = `${file?.name ?? ""}:${result?.totalPages ?? 0}:${result?.items?.length ?? 0}`
  if (key !== presentedKey) {
    setPresentedKey(key)
    setExcluded(new Set())
  }

  const itemsByPage = useMemo(() => {
    const map = new Map<number, ImportItem[]>()
    for (const item of result?.items ?? []) {
      const list = map.get(item.page) ?? []
      list.push(item)
      map.set(item.page, list)
    }
    return map
  }, [result?.items])

  const keptItems = useMemo(
    () => (result?.items ?? []).filter((_, index) => !excluded.has(index)),
    [result?.items, excluded],
  )

  const blockCount = keptItems.length
  const imageCount = keptItems.filter((i) => i.kind === "image").length
  const blockOver = limits?.blockLimit !== undefined && blockCount > limits.blockLimit
  const imageOver = limits?.imageLimit !== undefined && imageCount > limits.imageLimit
  const overLimit = blockOver || imageOver

  const toggle = (index: number) => {
    setExcluded((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  // Nothing to review when closed (the caller may pass placeholder props).
  if (!open || !file || !result) return null

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-3xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <div className="flex items-center gap-2 flex-wrap">
            <DialogTitle className="text-lg">Review import · {file.name}</DialogTitle>
            <Badge variant="secondary">{result.totalPages} page(s)</Badge>
            <Badge variant="secondary">{blockCount} block(s)</Badge>
            {imageCount > 0 && <Badge variant="secondary">{imageCount} image(s)</Badge>}
          </div>
          <DialogDescription>
            {excluded.size > 0
              ? `${excluded.size} item(s) will be skipped.`
              : "Everything below will be imported. Uncheck items you do not want."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-[140px_1fr] gap-4 min-h-0 flex-1">
          {/* Page strips */}
          <ScrollArea className="h-full pr-2">
            <div className="space-y-3">
              {result.pages.slice(0, MAX_STRIPS).map((info) => {
                const pageItems = itemsByPage.get(info.number) ?? []
                return (
                  <div key={info.number} className="space-y-1">
                    <div className="rounded-md border bg-muted/40 overflow-hidden">
                      <Document file={file} className="[&_.react-pdf__Document]:flex [&_.react-pdf__Document]:justify-center">
                        <Page pageNumber={info.number} width={120} renderTextLayer={false} renderAnnotationLayer={false} loading={null} />
                      </Document>
                    </div>
                    <div className="flex items-center gap-1 px-0.5">
                      <span className="text-[10px] text-muted-foreground">p.{info.number}</span>
                      <span className="text-[10px] text-muted-foreground">·</span>
                      <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
                        {info.engine === "vision" && <SparkleIcon className="size-2.5" weight="fill" />}
                        {info.engine === "blank" && <GhostIcon className="size-2.5" weight="fill" />}
                        {ENGINE_LABELS[info.engine]}
                      </span>
                      {pageItems.length > 0 && (
                        <span className="text-[10px] text-muted-foreground">· {pageItems.length}</span>
                      )}
                    </div>
                  </div>
                )
              })}
              {result.totalPages > MAX_STRIPS && (
                <p className="text-xs text-muted-foreground text-center py-2">
                  +{result.totalPages - MAX_STRIPS} more page(s)
                </p>
              )}
            </div>
          </ScrollArea>

          {/* Block list */}
          <ScrollArea className="h-full pr-2">
            <div className="space-y-2">
              {result.pages.map((info) => {
                const pageItems = itemsByPage.get(info.number) ?? []
                if (pageItems.length === 0) return null
                return (
                  <div key={info.number}>
                    <div className="flex items-center gap-1.5 py-1 sticky top-0 bg-background/95 backdrop-blur z-10">
                      <span className="text-xs font-medium text-muted-foreground">Page {info.number}</span>
                      {info.engine === "vision" && (
                        <Badge variant="secondary" className="gap-1 text-[10px]">
                          <SparkleIcon className="size-3" /> AI
                        </Badge>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {pageItems.map((item) => {
                        const globalIndex = result.items.indexOf(item)
                        const Icon = itemIcon(item.kind)
                        const excludedItem = excluded.has(globalIndex)
                        return (
                          <label
                            key={globalIndex}
                            className={cn(
                              "flex items-start gap-2 rounded-md border p-2 cursor-pointer transition-colors",
                              excludedItem ? "opacity-50" : "hover:bg-muted/50",
                            )}
                          >
                            <Checkbox
                              checked={!excludedItem}
                              onCheckedChange={() => toggle(globalIndex)}
                              className="mt-0.5"
                            />
                            <Icon className="size-4 mt-0.5 shrink-0 text-muted-foreground" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="text-sm font-medium">{ITEM_LABELS[item.kind]}</span>
                                <Badge className={cn("text-[10px]", confidenceTone(item.confidence))}>
                                  {itemConfidenceLabel(item.confidence)}
                                </Badge>
                              </div>
                              <p className="text-xs text-muted-foreground line-clamp-2 break-words">
                                {itemPreview(item)}
                              </p>
                            </div>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
              {keptItems.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-8">
                  No items selected — nothing will be imported.
                </p>
              )}
            </div>
          </ScrollArea>
        </div>

        <DialogFooter className="flex-col sm:flex-row items-stretch sm:items-center gap-3">
          {overLimit && (
            <p className="text-xs text-red-600 dark:text-red-400">
              {blockOver && limits?.blockLimit !== undefined && `This exceeds your ${limits.blockLimit}-block limit. `}
              {imageOver && limits?.imageLimit !== undefined && `This exceeds your ${limits.imageLimit}-image limit. `}
              Remove some items to continue.
            </p>
          )}
          <div className="flex gap-2 ml-auto">
            <Button variant="outline" onClick={onCancel}>Cancel</Button>
            {onAppend && (
              <Button variant="outline" disabled={overLimit || keptItems.length === 0} onClick={() => onAppend(keptItems)}>
                Append to current
              </Button>
            )}
            <Button disabled={overLimit || keptItems.length === 0} onClick={() => onNewDraft(keptItems)}>
              Import as new draft
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
