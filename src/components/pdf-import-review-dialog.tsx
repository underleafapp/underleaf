import { memo, useEffect, useMemo, useRef, useState } from "react"
import { Document, Page } from "react-pdf"
import {
  ArrowClockwiseIcon,
  CheckIcon,
  CodeIcon,
  FrameCornersIcon,
  GhostIcon,
  ImageSquareIcon,
  ListDashesIcon,
  MathOperationsIcon,
  MinusIcon,
  ParagraphIcon,
  PencilIcon,
  QuotesIcon,
  SparkleIcon,
  TableIcon,
  TextHIcon,
  XIcon,
} from "@phosphor-icons/react"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Checkbox } from "@/components/ui/checkbox"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { importModelToPlateValue } from "@/lib/import-model-to-plate"
import type { ImportItem, PdfImportResult } from "@/lib/import-model"
import { ensurePdfjsWorker } from "@/lib/pdfjs-setup"

ensurePdfjsWorker()

export interface PdfImportLimits {
  blockLimit?: number
  imageLimit?: number
}

interface PdfImportReviewDialogProps {
  open: boolean
  file: File
  result: PdfImportResult
  limits?: PdfImportLimits
  onCancel: () => void
  onNewDraft: (items: ImportItem[], options: { insertPageBreaks: boolean }) => void | Promise<void>
  onAppend?: (items: ImportItem[], options: { insertPageBreaks: boolean }) => void | Promise<void>
  onRetryPage?: (pageNumber: number) => Promise<void>
  cloudOcrPages?: number[]
  onCloudOcr?: (pageNumbers: number[]) => Promise<void>
}

const MAX_STRIPS = 60

/**
 * Initial number of page strips rendered in the review dialog. Rendering all
 * pages at once mounts dozens of pdf.js canvases on the main thread, which
 * starves the UI (including the commit button) for large PDFs — so strips
 * render in windows and grow as the user scrolls or selects pages.
 */
const STRIP_PAGE_SIZE = 12

const ITEM_LABELS: Record<ImportItem["kind"], string> = {
  heading: "Heading",
  paragraph: "Paragraph",
  list: "List",
  code: "Code",
  math: "Math",
  table: "Table",
  image: "Image",
  blockquote: "Quote",
  footnote: "Footnote",
  hr: "Divider",
  pagebreak: "Page Break",
}

const ENGINE_LABELS: Record<string, string> = {
  text: "Text extraction",
  vision: "AI reconstruction",
  blank: "Blank page",
  failed: "Not extracted",
}

interface DisplayItem {
  index: number
  item: ImportItem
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
    case "footnote": return item.text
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

function editableValue(item: ImportItem): string | null {
  switch (item.kind) {
    case "heading": return item.text
    case "paragraph": return item.text
    case "list": return item.items.join("\n")
    case "code": return item.code
    case "math": return item.expression
    case "table": return [
      ...(item.headers.length > 0 ? [item.headers] : []),
      ...item.rows,
    ].map((row) => row.join("\t")).join("\n")
    case "image": return item.caption ?? ""
    case "blockquote": return item.text
    case "footnote": return item.text
    default: return null
  }
}

function updateItemText(item: ImportItem, value: string): ImportItem {
  switch (item.kind) {
    case "heading": return { ...item, text: value }
    case "paragraph": return { ...item, text: value }
    case "list": return { ...item, items: value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) }
    case "code": return { ...item, code: value }
    case "math": return { ...item, expression: value }
    case "table": {
      const rows = value.split(/\r?\n/).filter((line) => line.trim() !== "").map((line) => line.split("\t"))
      const headers = item.headers.length > 0 ? (rows.shift() ?? []) : []
      return { ...item, headers, rows }
    }
    case "image": return { ...item, caption: value.trim() || undefined }
    case "blockquote": return { ...item, text: value }
    case "footnote": return { ...item, text: value }
    default: return item
  }
}

/**
 * One page strip in the source-pages column. Memoized so dialog state changes
 * (committing, exclusions, edits) never re-render the pdf.js `Page` canvases.
 * `onSelect` is a stable setter, so strips only re-render when the active page
 * or the page info actually changes.
 */
const PageStrip = memo(function PageStrip({
  info,
  active,
  itemCount,
  onSelect,
}: {
  info: PdfImportResult["pages"][number]
  active: boolean
  itemCount: number
  onSelect: (pageNumber: number) => void
}) {
  return (
    <button type="button" onClick={() => onSelect(info.number)} className={cn("w-full text-left rounded-md p-1 transition-colors", active ? "bg-primary/10 ring-1 ring-primary/40" : "hover:bg-muted/60")}>
      <div className="rounded-md border bg-muted/40 overflow-hidden">
        <Page pageNumber={info.number} width={120} renderTextLayer={false} renderAnnotationLayer={false} loading={null} />
      </div>
      <div className="flex items-center gap-1 px-0.5 pt-1">
        <span className="text-[10px] text-muted-foreground">p.{info.number}</span>
        <span className="text-[10px] text-muted-foreground">·</span>
        <span className="text-[10px] text-muted-foreground flex items-center gap-0.5 truncate">
          {info.engine === "vision" && <SparkleIcon className="size-2.5 shrink-0" weight="fill" />}
          {info.engine === "blank" && <GhostIcon className="size-2.5 shrink-0" weight="fill" />}
          {ENGINE_LABELS[info.engine]}
        </span>
        {itemCount > 0 && <span className="text-[10px] text-muted-foreground">· {itemCount}</span>}
      </div>
    </button>
  )
})

export function PdfImportReviewDialog({
  open,
  file,
  result,
  limits,
  onCancel,
  onNewDraft,
  onAppend,
  onRetryPage,
  cloudOcrPages = [],
  onCloudOcr,
}: PdfImportReviewDialogProps) {
  const [excluded, setExcluded] = useState<Set<number>>(new Set())
  const [editedItems, setEditedItems] = useState<Map<number, ImportItem>>(new Map())
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [editDraft, setEditDraft] = useState("")
  const [selectedPage, setSelectedPage] = useState(1)
  const [retryingPage, setRetryingPage] = useState<number | null>(null)
  const [retryError, setRetryError] = useState<string | null>(null)
  const [cloudBusy, setCloudBusy] = useState(false)
  const [cloudError, setCloudError] = useState<string | null>(null)
  const [committing, setCommitting] = useState(false)
  const [commitError, setCommitError] = useState<string | null>(null)
  const [insertPageBreaks, setInsertPageBreaks] = useState(true)
  const [stripWindow, setStripWindow] = useState(STRIP_PAGE_SIZE)
  const stripSentinelRef = useRef<HTMLDivElement | null>(null)

  const key = `${open}:${file?.name ?? ""}:${file?.size ?? 0}:${result?.totalPages ?? 0}:${result?.items?.length ?? 0}`

  useEffect(() => {
    setExcluded(new Set())
    setEditedItems(new Map())
    setEditingIndex(null)
    setEditDraft("")
    setRetryError(null)
    setCloudError(null)
    setCloudBusy(false)
    setCommitting(false)
    setCommitError(null)
    setSelectedPage(result?.pages?.[0]?.number ?? 1)
    setInsertPageBreaks(true)
    setStripWindow(STRIP_PAGE_SIZE)
  }, [key])

  // Reveal more page strips when the sentinel at the end of the list scrolls
  // into view. The observer is recreated per import session (result change);
  // the sentinel node itself persists across window bumps, so no re-observe
  // is needed as it moves further down.
  useEffect(() => {
    const el = stripSentinelRef.current
    if (!el || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setStripWindow((prev) => Math.min(MAX_STRIPS, prev + STRIP_PAGE_SIZE))
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [result?.pages])

  // Jumping to a page via the selector must reveal its strip even when the
  // current window does not include it yet.
  useEffect(() => {
    const index = (result?.pages ?? []).findIndex((page) => page.number === selectedPage)
    if (index >= 0) {
      setStripWindow((prev) => Math.max(prev, Math.min(MAX_STRIPS, index + 1)))
    }
  }, [selectedPage, result?.pages])

  useEffect(() => {
    setEditedItems(new Map())
    setEditingIndex(null)
  }, [result?.items])

  const displayItems = useMemo<DisplayItem[]>(
    () => (result?.items ?? []).map((item, index) => ({ index, item: editedItems.get(index) ?? item })),
    [result?.items, editedItems],
  )

  const itemsByPage = useMemo(() => {
    const map = new Map<number, DisplayItem[]>()
    for (const displayItem of displayItems) {
      const list = map.get(displayItem.item.page) ?? []
      list.push(displayItem)
      map.set(displayItem.item.page, list)
    }
    return map
  }, [displayItems])

  const keptItems = useMemo(
    () => displayItems.filter(({ index }) => !excluded.has(index)).map(({ item }) => item),
    [displayItems, excluded],
  )
  const mappedContent = useMemo(() => importModelToPlateValue(keptItems, { insertPageBreaks }), [keptItems, insertPageBreaks])
  const nodeCount = mappedContent.length
  const imageCount = mappedContent.filter((node) => (node as { type?: string }).type === "img").length
  const blockOver = limits?.blockLimit !== undefined && nodeCount > limits.blockLimit
  const imageOver = limits?.imageLimit !== undefined && imageCount > limits.imageLimit
  const overLimit = blockOver || imageOver
  const disabledReason = keptItems.length === 0
    ? "Select at least one valid item to continue."
    : overLimit
      ? "Remove items until the import is within your plan limits."
      : null
  const selectedInfo = result?.pages?.find((info) => info.number === selectedPage)
  const selectedItems = itemsByPage.get(selectedPage) ?? []

  const toggle = (index: number) => {
    setExcluded((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  const beginEdit = (displayItem: DisplayItem) => {
    const value = editableValue(displayItem.item)
    if (value === null) return
    setEditingIndex(displayItem.index)
    setEditDraft(value)
  }

  const saveEdit = () => {
    if (editingIndex === null) return
    const original = result.items[editingIndex]
    if (!original) return
    setEditedItems((previous) => {
      const next = new Map(previous)
      next.set(editingIndex, updateItemText(previous.get(editingIndex) ?? original, editDraft))
      return next
    })
    setEditingIndex(null)
  }

  const retryPage = async (pageNumber: number) => {
    if (!onRetryPage) return
    setRetryingPage(pageNumber)
    setRetryError(null)
    try {
      await onRetryPage(pageNumber)
    } catch (error) {
      setRetryError(error instanceof Error ? error.message : "AI reconstruction failed")
    } finally {
      setRetryingPage(null)
    }
  }

  const requestCloudOcr = async () => {
    if (!onCloudOcr || cloudOcrPages.length === 0) return
    setCloudBusy(true)
    setCloudError(null)
    try {
      await onCloudOcr(cloudOcrPages)
    } catch (error) {
      setCloudError(error instanceof Error ? error.message : "Cloud OCR failed")
    } finally {
      setCloudBusy(false)
    }
  }

  const commitNewDraft = async () => {
    setCommitting(true)
    setCommitError(null)
    // Yield so React paints the "Creating draft…" state before the commit
    // handler runs its heavy work; otherwise a slow save looks like a dead
    // button, especially with large PDFs still rendering behind the dialog.
    await new Promise((resolve) => setTimeout(resolve, 0))
    try {
      await onNewDraft(keptItems, { insertPageBreaks })
    } catch (error) {
      setCommitError(error instanceof Error ? error.message : "Could not create the draft")
      setCommitting(false)
    }
  }

  if (!open || !file || !result) return null

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !committing) onCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-5xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <div className="flex items-center gap-2 flex-wrap">
            <DialogTitle className="text-lg">Review import · {file.name}</DialogTitle>
            <Badge variant="secondary">{result.totalPages} page(s)</Badge>
            <Badge variant="secondary">{nodeCount} node(s)</Badge>
            {imageCount > 0 && <Badge variant="secondary">{imageCount} image(s)</Badge>}
          </div>
          <DialogDescription>Inspect the source page beside its reconstructed nodes. Edit or exclude anything that needs correction before importing.</DialogDescription>
          {cloudOcrPages.length > 0 && onCloudOcr && <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-2">
            <p><span className="font-medium">Optional cloud OCR:</span> {cloudOcrPages.length} page(s) still need reconstruction. The source will be sent only if you approve.</p>
            <Button size="sm" variant="outline" disabled={cloudBusy} onClick={() => void requestCloudOcr()}>{cloudBusy ? "Reconstructing…" : `Send ${cloudOcrPages.length} page(s) to cloud OCR`}</Button>
            {cloudError && <p className="text-red-600 dark:text-red-400">{cloudError}</p>}
          </div>}
        </DialogHeader>

        <Document file={file} className="min-h-0 flex-1">
          <div className="grid grid-cols-[140px_minmax(0,1fr)] gap-4 min-h-0 h-full">
            <ScrollArea className="h-full pr-2">
              <div className="space-y-3">
                {result.pages.slice(0, Math.min(stripWindow, MAX_STRIPS)).map((info) => {
                  const pageItems = itemsByPage.get(info.number) ?? []
                  return (
                    <PageStrip
                      key={info.number}
                      info={info}
                      active={selectedPage === info.number}
                      itemCount={pageItems.length}
                      onSelect={setSelectedPage}
                    />
                  )
                })}
                {result.pages.length > Math.min(stripWindow, MAX_STRIPS) && <div ref={stripSentinelRef} className="h-1" aria-hidden />}
                {result.totalPages > MAX_STRIPS && <p className="text-xs text-muted-foreground text-center py-2">Use the page selector to inspect later pages.</p>}
              </div>
            </ScrollArea>

            <div className="grid grid-cols-[minmax(160px,220px)_minmax(0,1fr)] gap-4 min-h-0">
              <div className="space-y-3 min-h-0">
                <div className="flex items-center gap-2">
                  <label htmlFor="pdf-import-page" className="text-xs font-medium text-muted-foreground">Source page</label>
                  <select id="pdf-import-page" value={selectedPage} onChange={(event) => setSelectedPage(Number(event.target.value))} className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-xs">
                    {result.pages.map((info) => <option key={info.number} value={info.number}>Page {info.number}</option>)}
                  </select>
                </div>
                <div className="rounded-lg border bg-muted/20 p-2 flex justify-center overflow-auto">
                  <Page pageNumber={selectedPage} width={200} renderTextLayer={false} renderAnnotationLayer={false} loading={null} />
                </div>
                {selectedInfo && <div className="rounded-lg border bg-background p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    {selectedInfo.engine === "vision" && <SparkleIcon className="size-4 text-amber-500" weight="fill" />}
                    {selectedInfo.engine === "blank" && <GhostIcon className="size-4 text-muted-foreground" weight="fill" />}
                    <span className="text-sm font-medium">{ENGINE_LABELS[selectedInfo.engine]}</span>
                  </div>
                  {selectedInfo.warnings?.map((warning) => <p key={warning} className="text-xs text-muted-foreground">{warning}</p>)}
                  {(selectedInfo.engine === "failed" || selectedInfo.engine === "blank" || selectedInfo.confidence === "low") && onRetryPage && <Button size="sm" variant="outline" className="w-full gap-1.5" disabled={retryingPage !== null} onClick={() => void retryPage(selectedPage)}><ArrowClockwiseIcon className={cn("size-3.5", retryingPage === selectedPage && "animate-spin")} />{retryingPage === selectedPage ? "Reconstructing…" : "Retry with AI"}</Button>}
                  {(selectedInfo.engine === "failed" || selectedInfo.engine === "blank") && !onRetryPage && <p className="text-xs text-muted-foreground">Sign in to reconstruct this page with AI.</p>}
                </div>}
                {retryError && <p className="text-xs text-red-600 dark:text-red-400">{retryError}</p>}
              </div>

              <ScrollArea className="h-full pr-2">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 sticky top-0 bg-background/95 backdrop-blur z-10 py-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-muted-foreground">Page {selectedPage}</span>
                      {selectedInfo?.engine === "vision" && <Badge variant="secondary" className="gap-1 text-[10px]"><SparkleIcon className="size-3" /> AI</Badge>}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="xs" onClick={() => setExcluded(new Set())}>Keep all</Button>
                      <Button variant="ghost" size="xs" onClick={() => setExcluded(new Set(displayItems.filter(({ item }) => item.confidence !== "low").map(({ index }) => index)))}>Keep low-confidence</Button>
                      <Button variant="ghost" size="xs" onClick={() => setExcluded(new Set(displayItems.filter(({ item }) => item.confidence !== "high").map(({ index }) => index)))}>Skip uncertain</Button>
                    </div>
                  </div>

                  {selectedItems.map((displayItem) => {
                    const { index, item } = displayItem
                    const Icon = itemIcon(item.kind)
                    const excludedItem = excluded.has(index)
                    const editable = editableValue(item) !== null
                    return <div key={index} className={cn("rounded-md border p-2 transition-colors", excludedItem ? "opacity-50" : "hover:bg-muted/50")}>
                      <div className="flex items-start gap-2">
                        <Checkbox checked={!excludedItem} onCheckedChange={() => toggle(index)} className="mt-0.5" aria-label={`Keep ${ITEM_LABELS[item.kind]}`} />
                        <Icon className="size-4 mt-0.5 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2"><span className="text-sm font-medium">{ITEM_LABELS[item.kind]}</span><Badge className={cn("text-[10px]", confidenceTone(item.confidence))}>{itemConfidenceLabel(item.confidence)}</Badge></div>
                          <p className="text-xs text-muted-foreground line-clamp-3 break-words whitespace-pre-wrap">{itemPreview(item)}</p>
                        </div>
                        {editable && <Button variant="ghost" size="icon-xs" aria-label={`Edit ${ITEM_LABELS[item.kind]}`} onClick={() => beginEdit(displayItem)}><PencilIcon className="size-3.5" /></Button>}
                      </div>
                      {editingIndex === index && <div className="mt-2 pl-8 space-y-2">
                        <Textarea value={editDraft} onChange={(event) => setEditDraft(event.target.value)} rows={item.kind === "code" || item.kind === "table" ? 8 : 4} className="text-xs font-mono" autoFocus />
                        <div className="flex justify-end gap-1.5"><Button size="xs" variant="ghost" onClick={() => setEditingIndex(null)}><XIcon className="size-3.5" />Cancel</Button><Button size="xs" onClick={saveEdit}><CheckIcon className="size-3.5" />Save</Button></div>
                      </div>}
                    </div>
                  })}

                  {selectedItems.length === 0 && <div className="rounded-lg border border-dashed p-6 text-center space-y-2"><p className="text-sm text-muted-foreground">No reconstructed blocks on this page.</p>{selectedInfo?.engine === "failed" && onRetryPage && <p className="text-xs text-muted-foreground">Retry with AI from the source panel.</p>}</div>}
                </div>
              </ScrollArea>
            </div>
          </div>
        </Document>

        {commitError && <p className="text-xs text-red-600 dark:text-red-400">{commitError}</p>}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <div className="flex items-center gap-2"><Checkbox id="pdf-import-pagebreaks" checked={insertPageBreaks} onCheckedChange={(checked) => setInsertPageBreaks(checked === true)} /><label htmlFor="pdf-import-pagebreaks" className="text-xs text-muted-foreground">Preserve source page breaks</label></div>
          <div className="text-xs text-muted-foreground">{excluded.size > 0 ? `${excluded.size} item(s) skipped · ` : ""}{keptItems.length} extracted item(s) selected</div>
        </div>

        <DialogFooter className="flex-col sm:flex-row items-stretch sm:items-center gap-3">
          {disabledReason && <p role="status" className="text-xs text-red-600 dark:text-red-400">{blockOver && limits?.blockLimit !== undefined && `This exceeds your ${limits.blockLimit}-block limit. `}{imageOver && limits?.imageLimit !== undefined && `This exceeds your ${limits.imageLimit}-image limit. `}{disabledReason}</p>}
          <div className="flex gap-2 ml-auto"><Button type="button" variant="outline" disabled={committing} onClick={onCancel}>Cancel</Button>{onAppend && <Button type="button" variant="outline" disabled={committing || disabledReason !== null} onClick={() => void onAppend(keptItems, { insertPageBreaks })}>Append to current</Button>}<Button type="button" data-testid="import-new-draft" disabled={committing || disabledReason !== null} title={disabledReason ?? undefined} onClick={() => void commitNewDraft()}>{committing ? "Creating draft…" : "Import as new draft"}</Button></div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
