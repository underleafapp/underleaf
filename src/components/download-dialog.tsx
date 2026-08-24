import { useEffect, useMemo, useState } from "react"
import { Document, Page, pdfjs } from "react-pdf"
import {
  ArrowCounterClockwiseIcon,
  BookOpenIcon,
  ImageIcon,
  PlusIcon,
  SpinnerGapIcon,
  WarningCircleIcon,
  XIcon,
} from "@phosphor-icons/react"
import { Analytics } from "@/lib/analytics"
import { submitCompile } from "@/lib/api"
import { useDraftStore } from "@/lib/draft-store"
import { CompileError } from "@/lib/typst"
import { validatePdfOptions } from "@/lib/validation"
import type { PdfOptions } from "@/lib/templates/render"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { InputBorderless } from "@/components/ui/input-borderless"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { FontFamilyPicker, fontStyle } from "@/components/font-family-picker"
import { VariantPicker } from "@/components/variant-picker"

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"

type PreviewState = "idle" | "compiling" | "ready" | "error"

interface FullDocumentPreviewProps {
  open: boolean
  contentRevision: number
}

/**
 * Compile the complete draft through the same media preprocessing + Typst
 * pipeline used by the real PDF export. Publishing preview is intentionally
 * isolated from the editor: the web document remains the primary surface and
 * PDF is a derived representation shown only while exporting.
 */
function FullDocumentPreview({ open, contentRevision }: FullDocumentPreviewProps) {
  const title = useDraftStore((state) => state.title)
  const blocks = useDraftStore((state) => state.blocks)
  const pdfOptions = useDraftStore((state) => state.pdfOptions)
  const variables = useDraftStore((state) => state.variables)
  const [url, setUrl] = useState<string | null>(null)
  const [pageCount, setPageCount] = useState(1)
  const [state, setState] = useState<PreviewState>("idle")
  const [errorText, setErrorText] = useState<string | null>(null)
  const [retryNonce, setRetryNonce] = useState(0)

  useEffect(() => {
    if (!open) return

    let cancelled = false
    const controller = new AbortController()
    setState("compiling")
    setErrorText(null)

    const timer = window.setTimeout(() => {
      submitCompile(title, blocks, pdfOptions, variables, controller.signal)
        .then((result) => {
          if (cancelled) return
          const blob = new Blob([result.pdf], { type: "application/pdf" })
          const nextUrl = URL.createObjectURL(blob)
          setUrl((previous) => {
            if (previous) URL.revokeObjectURL(previous)
            return nextUrl
          })
          setState("ready")
        })
        .catch((error: unknown) => {
          if (cancelled || (error instanceof DOMException && error.name === "AbortError")) return
          const message = error instanceof CompileError
            ? error.details || error.message
            : error instanceof Error
              ? error.message
              : String(error)
          setErrorText(message)
          setState("error")
        })
    }, 350)

    return () => {
      cancelled = true
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [open, contentRevision, retryNonce, title, blocks, pdfOptions, variables])

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url)
  }, [url])

  if (state === "error") {
    return (
      <div className="flex min-h-80 flex-col items-center justify-center gap-3 p-6 text-center">
        <WarningCircleIcon className="size-8 text-destructive/70" />
        <div>
          <p className="text-sm font-medium">PDF preview could not render</p>
          {errorText && (
            <p className="mt-2 max-w-sm break-words font-mono text-xs text-muted-foreground line-clamp-8">
              {errorText}
            </p>
          )}
        </div>
        <Button variant="outline" size="sm" onClick={() => setRetryNonce((value) => value + 1)}>
          <ArrowCounterClockwiseIcon className="size-3.5" />
          Retry preview
        </Button>
      </div>
    )
  }

  return (
    <div className="relative min-h-80">
      {url ? (
        <Document
          file={url}
          key={url}
          loading={null}
          onLoadSuccess={({ numPages }) => setPageCount(Math.max(1, numPages))}
          onLoadError={(error) => {
            setErrorText(error instanceof Error ? error.message : String(error))
            setState("error")
          }}
          className="flex flex-col items-center gap-4 py-2"
        >
          {Array.from({ length: pageCount }, (_, index) => (
            <Page
              key={index + 1}
              pageNumber={index + 1}
              width={312}
              devicePixelRatio={Math.min(window.devicePixelRatio || 1, 2)}
              renderTextLayer={false}
              renderAnnotationLayer={false}
              className="overflow-hidden rounded-md border border-border/60 bg-white shadow-md"
            />
          ))}
        </Document>
      ) : (
        <div className="min-h-80" />
      )}

      {state === "compiling" && (
        <div className="absolute inset-x-0 top-24 flex items-center justify-center pointer-events-none">
          <div className="flex items-center gap-2 rounded-full border bg-background/90 px-3 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur">
            <SpinnerGapIcon className="size-3.5 animate-spin" />
            Updating preview…
          </div>
        </div>
      )}
    </div>
  )
}

export interface DownloadDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onDownload: () => void
  disabled: boolean
}

function createCover(pdfOptions: PdfOptions): NonNullable<PdfOptions["coverPage"]> {
  return {
    enabled: false,
    title: "",
    author: "",
    subject: "",
    date: "",
    college: "",
    registrationNumber: "",
    lines: [],
    ...pdfOptions.coverPage,
  }
}

export function DownloadDialog({ open, onOpenChange, onDownload, disabled }: DownloadDialogProps) {
  const pdfOptions = useDraftStore((state) => state.pdfOptions)
  const setPdfOptions = useDraftStore((state) => state.setPdfOptions)
  const contentRevision = useDraftStore((state) => state.contentRevision)
  const cover = createCover(pdfOptions)
  const coverEnabled = cover.enabled === true
  const optionErrors = validatePdfOptions(pdfOptions)
  const inputStyle = fontStyle(cover.fontFamily)

  const previewSummary = useMemo(() => {
    const paper = pdfOptions.paperSize || "A4"
    const compression = pdfOptions.imageCompression?.enabled
      ? `${pdfOptions.imageCompression.level ?? 70}% images`
      : "original images"
    return `${paper} · ${compression}`
  }, [pdfOptions.paperSize, pdfOptions.imageCompression])

  const updateCover = (patch: Partial<NonNullable<PdfOptions["coverPage"]>>) => {
    setPdfOptions((previous) => ({
      ...previous,
      coverPage: { ...createCover(previous), ...patch },
    }))
  }

  const toggleCover = (enabled: boolean) => {
    Analytics.pdfOptionChanged("coverPage.enabled", enabled)
    updateCover({ enabled })
  }

  const updateLine = (index: number, field: "label" | "value", value: string) => {
    updateCover({
      lines: (cover.lines ?? []).map((line, currentIndex) => (
        currentIndex === index ? { ...line, [field]: value } : line
      )),
    })
  }

  const addLine = () => updateCover({ lines: [...(cover.lines ?? []), { label: "", value: "" }] })
  const removeLine = (index: number) => updateCover({
    lines: (cover.lines ?? []).filter((_, currentIndex) => currentIndex !== index),
  })

  const handleDownload = () => {
    onDownload()
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-hidden sm:max-w-5xl lg:max-w-6xl flex flex-col p-0 gap-0">
        <DialogHeader className="border-b px-6 py-5">
          <DialogTitle>Export PDF</DialogTitle>
          <DialogDescription>
            Preview the published document and adjust PDF-only settings. Your editor layout is unchanged.
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(340px,0.82fr)_minmax(360px,1.18fr)]">
          <div className="min-h-0 overflow-y-auto border-b p-5 md:border-b-0 md:border-r">
            <div className="space-y-5">
              <section className="rounded-xl border border-border/60 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <BookOpenIcon className="size-4 shrink-0" />
                    <div className="min-w-0">
                      <Label htmlFor="export-cover-enabled" className="font-medium">Cover Page</Label>
                      <p className="mt-0.5 text-xs text-muted-foreground">Optional first page for the exported PDF.</p>
                    </div>
                  </div>
                  <Switch id="export-cover-enabled" checked={coverEnabled} onCheckedChange={toggleCover} />
                </div>

                {coverEnabled && (
                  <div className="mt-4 space-y-4 border-t pt-4">
                    <div>
                      <Label className="mb-2 block text-xs text-muted-foreground">Style</Label>
                      <VariantPicker
                        value={cover.variant || "centered"}
                        onChange={(variant) => {
                          Analytics.pdfOptionChanged("coverPage.variant", variant)
                          updateCover({ variant: variant as "centered" | "minimal" | "academic" })
                        }}
                        options={[
                          { value: "centered", label: "Centered", preview: <div className="flex h-full flex-col items-center justify-center text-center"><div className="text-[10px] font-bold">Title</div><div className="text-[8px] text-muted-foreground">Author</div></div> },
                          { value: "minimal", label: "Minimal", preview: <div className="flex h-full w-full flex-col items-start justify-center"><div className="text-[10px] font-bold">Title</div><div className="my-0.5 w-full border-t" /><div className="text-[8px] text-muted-foreground">Author</div></div> },
                          { value: "academic", label: "Academic", preview: <div className="flex h-full w-full flex-col items-center justify-center"><div className="text-[8px] text-muted-foreground">College</div><div className="my-0.5 w-3/4 border-t" /><div className="text-[10px] font-bold">Title</div></div> },
                        ]}
                      />
                    </div>

                    <div className="space-y-3">
                      <div>
                        <Label htmlFor="export-cover-title" className={optionErrors["coverPage.title"] ? "text-destructive" : undefined}>
                          {optionErrors["coverPage.title"] || "Title"}
                        </Label>
                        <InputBorderless id="export-cover-title" aria-label="Title" value={cover.title} onChange={(event) => updateCover({ title: event.target.value })} placeholder="Document title" style={inputStyle} />
                      </div>
                      <div>
                        <Label htmlFor="export-cover-author" className={optionErrors["coverPage.author"] ? "text-destructive" : undefined}>
                          {optionErrors["coverPage.author"] || "Author"}
                        </Label>
                        <InputBorderless id="export-cover-author" aria-label="Author" value={cover.author} onChange={(event) => updateCover({ author: event.target.value })} placeholder="Author name" style={inputStyle} />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label htmlFor="export-cover-subject">Subject</Label>
                          <InputBorderless id="export-cover-subject" value={cover.subject} onChange={(event) => updateCover({ subject: event.target.value })} placeholder="Subject" style={inputStyle} />
                        </div>
                        <div>
                          <Label htmlFor="export-cover-date">Date</Label>
                          <InputBorderless id="export-cover-date" value={cover.date} onChange={(event) => updateCover({ date: event.target.value })} placeholder="{{currentDate}}" style={inputStyle} />
                        </div>
                        <div>
                          <Label htmlFor="export-cover-college">College</Label>
                          <InputBorderless id="export-cover-college" value={cover.college} onChange={(event) => updateCover({ college: event.target.value })} placeholder="University" style={inputStyle} />
                        </div>
                        <div>
                          <Label htmlFor="export-cover-reg">Reg. No.</Label>
                          <InputBorderless id="export-cover-reg" value={cover.registrationNumber} onChange={(event) => updateCover({ registrationNumber: event.target.value })} placeholder="Registration number" style={inputStyle} />
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <Label className={optionErrors["coverPage.lines"] ? "text-destructive" : undefined}>
                          {optionErrors["coverPage.lines"] || "Custom Lines"}
                        </Label>
                        <Button variant="ghost" size="xs" onClick={addLine}>
                          <PlusIcon /> Add
                        </Button>
                      </div>
                      <div className="space-y-1.5">
                        {(cover.lines ?? []).map((line, index) => (
                          <div key={index} className="grid grid-cols-[0.8fr_1.2fr_auto] items-center gap-1.5">
                            <InputBorderless value={line.label} onChange={(event) => updateLine(index, "label", event.target.value)} placeholder="Label" aria-label={`Custom line ${index + 1} label`} style={inputStyle} />
                            <InputBorderless value={line.value} onChange={(event) => updateLine(index, "value", event.target.value)} placeholder="Value" aria-label={`Custom line ${index + 1} value`} style={inputStyle} />
                            <Button variant="ghost" size="icon-xs" aria-label="Remove line" onClick={() => removeLine(index)}>
                              <XIcon />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div>
                      <Label className="mb-1.5 block">Font Family</Label>
                      <FontFamilyPicker value={cover.fontFamily} onChange={(fontFamily) => updateCover({ fontFamily })} />
                    </div>
                  </div>
                )}
              </section>

              <section className="rounded-xl border border-border/60 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <ImageIcon className="size-4 shrink-0" />
                    <div>
                      <Label htmlFor="export-compression" className="font-medium">Image Compression</Label>
                      <p className="mt-0.5 text-xs text-muted-foreground">Reduce PDF file size without changing the web document.</p>
                    </div>
                  </div>
                  <Switch
                    id="export-compression"
                    checked={pdfOptions.imageCompression?.enabled === true}
                    onCheckedChange={(enabled) => setPdfOptions((previous) => ({
                      ...previous,
                      imageCompression: { enabled, level: previous.imageCompression?.level ?? 70 },
                    }))}
                  />
                </div>

                {pdfOptions.imageCompression?.enabled && (
                  <div className="mt-4 border-t pt-4">
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">Quality</span>
                      <span className="font-medium">{pdfOptions.imageCompression.level ?? 70}%</span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={100}
                      value={pdfOptions.imageCompression.level ?? 70}
                      onChange={(event) => setPdfOptions((previous) => ({
                        ...previous,
                        imageCompression: { enabled: true, level: Number.parseInt(event.target.value, 10) || 70 },
                      }))}
                      className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-neutral-200 accent-foreground dark:bg-neutral-700"
                    />
                    <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
                      <span>Smaller file</span>
                      <span>Better quality</span>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>

          <aside className="min-h-0 overflow-y-auto bg-muted/25 p-4 md:p-5">
            <div className="sticky top-0 z-10 mb-3 flex items-center justify-between rounded-lg border bg-background/90 px-3 py-2 backdrop-blur">
              <div>
                <p className="text-xs font-medium">Published preview</p>
                <p className="text-[11px] text-muted-foreground">{previewSummary}</p>
              </div>
              <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-medium text-muted-foreground">Typst</span>
            </div>
            <FullDocumentPreview open={open} contentRevision={contentRevision} />
          </aside>
        </div>

        <DialogFooter className="border-t px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleDownload} disabled={disabled}>Download PDF</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
