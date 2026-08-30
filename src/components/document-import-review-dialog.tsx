import { useEffect, useMemo, useState } from "react"
import { CheckIcon, CodeIcon, FileTextIcon, ImageSquareIcon, ListDashesIcon, MathOperationsIcon, MinusIcon, PencilIcon, QuotesIcon, SparkleIcon, TableIcon, TextHIcon, WarningIcon, XIcon } from "@phosphor-icons/react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
import { importModelToPlateValue } from "@/lib/import-model-to-plate"
import type { DocumentImportResult, ImportItem } from "@/lib/import-model"
import { PdfImportReviewDialog, type PdfImportLimits } from "@/components/pdf-import-review-dialog"

interface DocumentImportReviewDialogProps {
  open: boolean
  file: File
  result: DocumentImportResult
  limits?: PdfImportLimits
  onCancel: () => void
  onNewDraft: (items: ImportItem[], options: { insertPageBreaks: boolean }) => void | Promise<void>
  onAppend?: (items: ImportItem[], options: { insertPageBreaks: boolean }) => void | Promise<void>
  onRetryPage?: (pageNumber: number) => Promise<void>
  cloudOcrPages?: number[]
  onCloudOcr?: (pageNumbers: number[]) => Promise<void>
}

const labels: Record<ImportItem["kind"], string> = {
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
  pagebreak: "Page break",
}

function iconFor(kind: ImportItem["kind"]) {
  switch (kind) {
    case "heading": return TextHIcon
    case "list": return ListDashesIcon
    case "code": return CodeIcon
    case "math": return MathOperationsIcon
    case "table": return TableIcon
    case "image": return ImageSquareIcon
    case "blockquote": return QuotesIcon
    case "footnote": return FileTextIcon
    case "hr": return MinusIcon
    default: return FileTextIcon
  }
}

function previewFor(item: ImportItem): string {
  switch (item.kind) {
    case "heading": return item.text
    case "paragraph": return item.text
    case "list": return item.items.join(" · ")
    case "code": return item.code.split("\n")[0] ?? ""
    case "math": return item.expression
    case "table": return `${item.rows.length} row(s) · ${item.headers.length || item.rows[0]?.length || 0} column(s)`
    case "image": return item.caption || "Embedded figure"
    case "blockquote": return item.text
    case "footnote": return item.text
    case "hr": return "Horizontal divider"
    case "pagebreak": return "Preserve source page break"
  }
}

function editableValue(item: ImportItem): string | null {
  switch (item.kind) {
    case "heading": return item.text
    case "paragraph": return item.text
    case "list": return item.items.join("\n")
    case "code": return item.code
    case "math": return item.expression
    case "table": return [...(item.headers.length > 0 ? [item.headers] : []), ...item.rows].map((row) => row.join("\t")).join("\n")
    case "image": return item.caption ?? ""
    case "blockquote": return item.text
    case "footnote": return item.text
    default: return null
  }
}

function withEditedValue(item: ImportItem, value: string): ImportItem {
  switch (item.kind) {
    case "heading": return { ...item, text: value }
    case "paragraph": return { ...item, text: value }
    case "list": return { ...item, items: value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean) }
    case "code": return { ...item, code: value }
    case "math": return { ...item, expression: value }
    case "table": {
      const rows = value.split(/\r?\n/).filter(Boolean).map((row) => row.split("\t"))
      return { ...item, headers: item.headers.length > 0 ? (rows.shift() ?? []) : [], rows }
    }
    case "image": return { ...item, caption: value.trim() || undefined }
    case "blockquote": return { ...item, text: value }
    case "footnote": return { ...item, text: value }
    default: return item
  }
}

function confidenceTone(confidence: ImportItem["confidence"]): string {
  return confidence === "high"
    ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    : confidence === "medium"
      ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
      : "bg-red-500/10 text-red-700 dark:text-red-300"
}

function DocxReview({ props }: { props: DocumentImportReviewDialogProps }) {
  const { open, file, result, limits, onCancel, onNewDraft, onAppend, cloudOcrPages, onCloudOcr } = props
  const [excluded, setExcluded] = useState<Set<number>>(new Set())
  const [edited, setEdited] = useState<Map<number, ImportItem>>(new Map())
  const [selected, setSelected] = useState(0)
  const [editing, setEditing] = useState<number | null>(null)
  const [draft, setDraft] = useState("")
  const [ocrBusy, setOcrBusy] = useState(false)
  const [ocrError, setOcrError] = useState<string | null>(null)
  const [committing, setCommitting] = useState(false)
  const [commitError, setCommitError] = useState<string | null>(null)

  useEffect(() => {
    setExcluded(new Set())
    setEdited(new Map())
    setSelected(0)
    setEditing(null)
    setDraft("")
    setOcrError(null)
    setCommitting(false)
    setCommitError(null)
  }, [open, file?.name, file?.size, result?.items])

  const displayItems = useMemo(() => result.items.map((item, index) => ({ item: edited.get(index) ?? item, index })), [result.items, edited])
  const keptItems = displayItems.filter(({ index }) => !excluded.has(index)).map(({ item }) => item)
  const content = useMemo(() => importModelToPlateValue(keptItems, { insertPageBreaks: true }), [keptItems])
  const imageCount = content.filter((node) => (node as { type?: string }).type === "img").length
  const blockOver = limits?.blockLimit !== undefined && content.length > limits.blockLimit
  const imageOver = limits?.imageLimit !== undefined && imageCount > limits.imageLimit
  const disabledReason = content.length === 0
    ? "Select at least one valid item to continue."
    : blockOver || imageOver
      ? "Remove items until the import is within your plan limits."
      : null
  const selectedItem = displayItems[selected]

  if (!open || !file || !result) return null

  const saveEdit = () => {
    if (editing === null) return
    setEdited((previous) => new Map(previous).set(editing, withEditedValue(previous.get(editing) ?? result.items[editing], draft)))
    setEditing(null)
  }

  const requestCloudOcr = async () => {
    if (!onCloudOcr || !cloudOcrPages?.length) return
    setOcrBusy(true)
    setOcrError(null)
    try {
      await onCloudOcr(cloudOcrPages)
    } catch (error) {
      setOcrError(error instanceof Error ? error.message : "Cloud OCR failed")
    } finally {
      setOcrBusy(false)
    }
  }

  const commitNewDraft = async () => {
    setCommitting(true)
    setCommitError(null)
    // Yield so React paints the "Creating draft…" state before the commit
    // handler runs its heavy work; otherwise a slow save looks like a dead
    // button.
    await new Promise((resolve) => setTimeout(resolve, 0))
    try {
      await onNewDraft(keptItems, { insertPageBreaks: true })
    } catch (error) {
      setCommitError(error instanceof Error ? error.message : "Could not create the draft")
      setCommitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !committing) onCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-5xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <div className="flex items-center gap-2 flex-wrap">
            <DialogTitle className="text-lg">Review Word import · {file.name}</DialogTitle>
            <Badge variant="secondary">{displayItems.length} extracted</Badge>
            <Badge variant="secondary">{content.length} nodes</Badge>
            {imageCount > 0 && <Badge variant="secondary">{imageCount} images</Badge>}
          </div>
          <DialogDescription>Make a clean, editable document from the Word flow. Every item can be checked, edited, or excluded before it reaches the canvas.</DialogDescription>
        </DialogHeader>

        {(result.warnings?.length ?? 0) > 0 && <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"><div className="flex items-center gap-2 font-medium"><WarningIcon className="size-4" />{result.warnings?.length} import note(s)</div><div className="mt-1 space-y-1">{result.warnings?.slice(0, 4).map((warning) => <p key={`${warning.code}-${warning.message}`}>{warning.message}</p>)}</div></div>}

        {(cloudOcrPages?.length ?? 0) > 0 && onCloudOcr && <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-xs"><div><p className="font-medium">Some PDF pages need a second look</p><p className="text-muted-foreground">Send only the {cloudOcrPages?.length} selected page(s) to cloud OCR. Your text-layer pages stay on this device.</p></div><Button size="sm" variant="outline" disabled={ocrBusy} onClick={() => void requestCloudOcr()} className="shrink-0 gap-1.5"><SparkleIcon className="size-3.5" />{ocrBusy ? "Reconstructing…" : "Allow cloud OCR"}</Button></div>}
        {ocrError && <p className="text-xs text-red-600 dark:text-red-400">{ocrError}</p>}

        <div className="grid min-h-0 flex-1 grid-cols-[minmax(180px,260px)_minmax(0,1fr)] gap-4">
          <ScrollArea className="rounded-xl border bg-muted/20">
            <div className="space-y-1 p-2">
              {displayItems.map(({ item, index }) => {
                const Icon = iconFor(item.kind)
                const isExcluded = excluded.has(index)
                return <button key={item.id ?? index} type="button" onClick={() => setSelected(index)} className={cn("w-full rounded-lg px-2.5 py-2 text-left transition-colors", selected === index ? "bg-primary/10 ring-1 ring-primary/30" : "hover:bg-muted", isExcluded && "opacity-50")}>
                  <div className="flex items-start gap-2"><Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><div className="min-w-0"><div className="flex items-center gap-1.5"><span className="text-xs font-medium">{labels[item.kind]}</span><span className={cn("rounded-full px-1.5 py-0.5 text-[9px]", confidenceTone(item.confidence))}>{item.confidence}</span></div><p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{previewFor(item)}</p></div></div>
                </button>
              })}
            </div>
          </ScrollArea>

          <ScrollArea className="rounded-xl border bg-background">
            <div className="space-y-3 p-4">
              {selectedItem ? <div className="rounded-xl border bg-muted/15 p-4">
                <div className="flex items-start gap-3"><div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">{(() => { const Icon = iconFor(selectedItem.item.kind); return <Icon className="size-4" /> })()}</div><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h3 className="text-sm font-semibold">{labels[selectedItem.item.kind]}</h3><Badge className={cn("text-[10px]", confidenceTone(selectedItem.item.confidence))}>{selectedItem.item.confidence} confidence</Badge></div><p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">{previewFor(selectedItem.item)}</p></div><Checkbox checked={!excluded.has(selectedItem.index)} onCheckedChange={() => setExcluded((previous) => { const next = new Set(previous); if (next.has(selectedItem.index)) next.delete(selectedItem.index); else next.add(selectedItem.index); return next })} aria-label="Include this item" /></div>
                {selectedItem.item.kind === "image" && selectedItem.item.preview && <div className="mt-4 overflow-hidden rounded-lg border bg-muted/20"><img src={selectedItem.item.preview} alt={selectedItem.item.caption || "Imported image"} className="max-h-72 w-full object-contain" /></div>}
                {editableValue(selectedItem.item) !== null && <div className="mt-4 flex justify-end"><Button size="sm" variant="outline" className="gap-1.5" onClick={() => { setEditing(selectedItem.index); setDraft(editableValue(selectedItem.item) ?? "") }}><PencilIcon className="size-3.5" />Edit item</Button></div>}
                {editing === selectedItem.index && <div className="mt-3 space-y-2"><Textarea value={draft} onChange={(event) => setDraft(event.target.value)} rows={selectedItem.item.kind === "code" || selectedItem.item.kind === "table" ? 10 : 6} className="font-mono text-xs" autoFocus /><div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setEditing(null)}><XIcon className="size-3.5" />Cancel</Button><Button size="sm" onClick={saveEdit}><CheckIcon className="size-3.5" />Save</Button></div></div>}
              </div> : <p className="p-8 text-center text-sm text-muted-foreground">Select an extracted item to review it.</p>}
              <div className="rounded-xl border border-dashed p-3 text-xs text-muted-foreground"><p className="font-medium text-foreground">Import summary</p><p className="mt-1">{excluded.size > 0 ? `${excluded.size} item(s) excluded · ` : ""}{keptItems.length} item(s) selected · {content.length} node(s) · {imageCount} image(s)</p></div>
            </div>
          </ScrollArea>
        </div>

        {commitError && <p className="text-xs text-red-600 dark:text-red-400">{commitError}</p>}
        <DialogFooter className="flex-col items-stretch gap-3 border-t pt-3 sm:flex-row sm:items-center">
          {disabledReason && <p role="status" className="text-xs text-red-600 dark:text-red-400">{blockOver ? `This exceeds your ${limits?.blockLimit}-block limit. ` : ""}{imageOver ? `This exceeds your ${limits?.imageLimit}-image limit. ` : ""}{disabledReason}</p>}
          <div className="ml-auto flex gap-2"><Button type="button" variant="outline" disabled={committing} onClick={onCancel}>Cancel</Button>{onAppend && <Button type="button" variant="outline" disabled={committing || disabledReason !== null} onClick={() => void onAppend(keptItems, { insertPageBreaks: true })}>Append to current</Button>}<Button type="button" data-testid="import-new-draft" disabled={committing || disabledReason !== null} title={disabledReason ?? undefined} onClick={() => void commitNewDraft()}>{committing ? "Creating draft…" : "Import as new draft"}</Button></div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** One review contract with source-specific previews behind a single API. */
export function DocumentImportReviewDialog(props: DocumentImportReviewDialogProps) {
  if (!props.open || !props.result || !props.file) return null
  if (props.result.source !== "docx") {
    return <PdfImportReviewDialog
      {...props}
      result={props.result}
      cloudOcrPages={props.cloudOcrPages}
      onCloudOcr={props.onCloudOcr}
    />
  }
  return <DocxReview props={props} />
}
