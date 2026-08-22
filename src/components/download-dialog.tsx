import { useEffect, useState } from "react"
import { pdfjs, Document, Page } from "react-pdf"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { InputBorderless } from "@/components/ui/input-borderless"
import { Field, FieldGroup, FieldLabel, FieldContent } from "@/components/ui/field"
import { VariantPicker } from "@/components/variant-picker"
import { FontFamilyPicker, fontStyle } from "@/components/font-family-picker"
import { PlusIcon, XIcon, ImageIcon, SpinnerGapIcon, WarningCircleIcon, ArrowCounterClockwiseIcon, BookOpenIcon } from "@phosphor-icons/react"
import { useDraftStore } from "@/lib/draft-store"
import { validatePdfOptions } from "@/lib/validation"
import { buildCoverPreviewSource, type PdfOptions } from "@/lib/templates/render"
import { compileToPdf, CompileError } from "@/lib/typst"
import { Analytics } from "@/lib/analytics"

pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"

// ─── Live cover preview ──────────────────────────────────────────────────

type PreviewState = "off" | "compiling" | "ready" | "error"

/**
 * Compiles a cover-page-only document through the real Typst engine using
 * the same page setup as a full export, so the preview is pixel-faithful.
 * Recompiles are debounced and abortable; the last good frame stays visible
 * behind the spinner while a recompile runs.
 */
function CoverPreview({ pdfOptions, previewKey }: { pdfOptions: PdfOptions; previewKey: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [state, setState] = useState<PreviewState>("compiling")
  const [errorText, setErrorText] = useState<string | null>(null)
  const [retryNonce, setRetryNonce] = useState(0)

  useEffect(() => {
    const src = buildCoverPreviewSource(pdfOptions)
    if (!src) {
      setUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return null
      })
      setState("off")
      return
    }

    let cancelled = false
    const controller = new AbortController()
    setState((s) => (s === "ready" ? "ready" : "compiling"))

    const timer = setTimeout(() => {
      compileToPdf(src, undefined, controller.signal)
        .then((result) => {
          if (cancelled) return
          const blob = new Blob([result.pdf], { type: "application/pdf" })
          const next = URL.createObjectURL(blob)
          setUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev)
            return next
          })
          setState("ready")
          setErrorText(null)
        })
        .catch((err: unknown) => {
          if (cancelled || (err instanceof DOMException && err.name === "AbortError")) return
          setState("error")
          setErrorText(
            err instanceof CompileError
              ? err.details || err.message
              : err instanceof Error
                ? err.message
                : String(err),
          )
        })
    }, 450)

    return () => {
      cancelled = true
      controller.abort()
      clearTimeout(timer)
    }
  }, [previewKey, retryNonce])

  if (state === "off") {
    return (
      <div className="flex flex-col items-center justify-center gap-2 h-full min-h-64 text-center p-6">
        <BookOpenIcon className="size-8 text-muted-foreground/40" />
        <p className="text-sm text-muted-foreground">Cover page is off</p>
        <p className="text-xs text-muted-foreground/70">Turn it on to design the first page of your PDF.</p>
      </div>
    )
  }

  if (state === "error") {
    return (
      <div className="flex flex-col items-center justify-center gap-3 h-full min-h-64 text-center p-6">
        <WarningCircleIcon className="size-8 text-destructive/70" />
        <p className="text-sm font-medium">Cover failed to render</p>
        {errorText && <p className="text-xs text-muted-foreground/70 font-mono max-w-xs break-words line-clamp-6">{errorText}</p>}
        <Button variant="outline" size="sm" onClick={() => setRetryNonce((n) => n + 1)}>
          <ArrowCounterClockwiseIcon className="size-3.5" />
          Retry
        </Button>
      </div>
    )
  }

  return (
    <div className="relative w-full">
      {url ? (
        <Document
          file={url}
          key={url}
          loading={null}
          onLoadError={() => setState("error")}
          className="flex justify-center"
        >
          <Page
            pageNumber={1}
            width={272}
            devicePixelRatio={Math.min(window.devicePixelRatio || 1, 2)}
            renderTextLayer={false}
            renderAnnotationLayer={false}
            className="rounded-lg overflow-hidden shadow-md border border-border/60 bg-white"
          />
        </Document>
      ) : null}
      {state === "compiling" && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <SpinnerGapIcon className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
        </div>
      )}
    </div>
  )
}

// ─── Cover settings form ─────────────────────────────────────────────────

export interface DownloadDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onDownload: () => void
  disabled: boolean
}

export function DownloadDialog({ open, onOpenChange, onDownload, disabled }: DownloadDialogProps) {
  const pdfOptions = useDraftStore((s) => s.pdfOptions)
  const setPdfOptions = useDraftStore((s) => s.setPdfOptions)

  const cover = pdfOptions.coverPage
  const coverEnabled = !!cover?.enabled

  // Stable serialization of everything the preview depends on, so the
  // preview effect only re-runs when the rendered output would change.
  const previewKey = open
    ? JSON.stringify({
        c: cover ?? null,
        paperSize: pdfOptions.paperSize,
        margin: pdfOptions.margin,
        customMargins: pdfOptions.customMargins,
        fontFamily: pdfOptions.fontFamily,
        fontSize: pdfOptions.fontSize,
      })
    : ""

  // Inline validation for cover fields (enforceMandatory interplay).
  const optionErrors = validatePdfOptions(pdfOptions)
  const titleError = coverEnabled ? optionErrors["coverPage.title"] : undefined
  const authorError = coverEnabled ? optionErrors["coverPage.author"] : undefined
  const linesError = coverEnabled ? optionErrors["coverPage.lines"] : undefined

  const updateCover = (patch: Partial<NonNullable<PdfOptions["coverPage"]>>) => {
    setPdfOptions((p) => ({
      ...p,
      coverPage: { enabled: false, title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [], ...p.coverPage, ...patch },
    }))
  }

  const toggleCover = (enabled: boolean) => {
    Analytics.pdfOptionChanged("coverPage.enabled", enabled)
    updateCover({ enabled })
  }

  const updateLine = (i: number, field: "label" | "value", val: string) => {
    const lines = (cover?.lines ?? []).map((l, j) => (j === i ? { ...l, [field]: val } : l))
    updateCover({ lines })
  }

  const addLine = () => updateCover({ lines: [...(cover?.lines ?? []), { label: "", value: "" }] })

  const removeLine = (i: number) => updateCover({ lines: (cover?.lines ?? []).filter((_, j) => j !== i) })

  const handleDownload = () => {
    onDownload()
    onOpenChange(false)
  }

  const inputStyle = fontStyle(cover?.fontFamily)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl lg:max-w-4xl max-h-[85vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>Export PDF</DialogTitle>
          <DialogDescription>
            Configure the cover page and image compression before downloading.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_300px] gap-6 min-h-0 overflow-y-auto pr-1">
          {/* Settings column */}
          <div className="flex flex-col gap-5 min-w-0">
            <section className="rounded-xl border border-border/60 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BookOpenIcon className="size-4" />
                  <Label htmlFor="dd-cover-enabled" className="font-medium">Cover Page</Label>
                </div>
                <Switch
                  id="dd-cover-enabled"
                  checked={coverEnabled}
                  onCheckedChange={toggleCover}
                />
              </div>

              {coverEnabled && cover && (
                <FieldGroup>
                  <Field>
                    <FieldLabel>Style</FieldLabel>
                    <FieldContent>
                      <VariantPicker
                        value={cover.variant || "centered"}
                        onChange={(v) => {
                          Analytics.pdfOptionChanged("coverPage.variant", v)
                          updateCover({ variant: v as "centered" | "minimal" | "academic" })
                        }}
                        options={[
                          { value: "centered", label: "Centered", preview: <div className="flex flex-col items-center justify-center h-full text-center"><div className="text-[10px] font-bold leading-tight">Title</div><div className="text-[8px] text-muted-foreground leading-tight">Author</div></div> },
                          { value: "minimal", label: "Minimal", preview: <div className="flex flex-col items-start justify-center h-full w-full"><div className="text-[10px] font-bold leading-tight">Title</div><div className="w-full border-t border-border my-0.5"></div><div className="text-[8px] text-muted-foreground leading-tight">Author</div></div> },
                          { value: "academic", label: "Academic", preview: <div className="flex flex-col items-center justify-center h-full w-full"><div className="text-[8px] text-muted-foreground leading-tight">College</div><div className="w-3/4 border-t border-border my-0.5"></div><div className="text-[10px] font-bold leading-tight">Title</div></div> },
                        ]}
                      />
                    </FieldContent>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="dd-cover-title">{titleError ? <span className="text-destructive">{titleError}</span> : "Title"}</FieldLabel>
                    <FieldContent><InputBorderless id="dd-cover-title" value={cover.title} onChange={(e) => updateCover({ title: e.target.value })} placeholder="Document Title" style={inputStyle} /></FieldContent>
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="dd-cover-author">{authorError ? <span className="text-destructive">{authorError}</span> : "Author"}</FieldLabel>
                    <FieldContent><InputBorderless id="dd-cover-author" value={cover.author} onChange={(e) => updateCover({ author: e.target.value })} placeholder="Author Name" style={inputStyle} /></FieldContent>
                  </Field>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
                    <Field>
                      <FieldLabel htmlFor="dd-cover-subject">Subject</FieldLabel>
                      <FieldContent><InputBorderless id="dd-cover-subject" value={cover.subject} onChange={(e) => updateCover({ subject: e.target.value })} placeholder="Subject" style={inputStyle} /></FieldContent>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="dd-cover-date">Date</FieldLabel>
                      <FieldContent><InputBorderless id="dd-cover-date" value={cover.date} onChange={(e) => updateCover({ date: e.target.value })} placeholder="{{currentDate}}" style={inputStyle} /></FieldContent>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="dd-cover-college">College</FieldLabel>
                      <FieldContent><InputBorderless id="dd-cover-college" value={cover.college} onChange={(e) => updateCover({ college: e.target.value })} placeholder="University Name" style={inputStyle} /></FieldContent>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="dd-cover-regno">Reg. No.</FieldLabel>
                      <FieldContent><InputBorderless id="dd-cover-regno" value={cover.registrationNumber} onChange={(e) => updateCover({ registrationNumber: e.target.value })} placeholder="Registration Number" style={inputStyle} /></FieldContent>
                    </Field>
                  </div>
                  <Field>
                    <FieldLabel>{linesError ? <span className="text-destructive">{linesError}</span> : "Custom Lines"}</FieldLabel>
                    <FieldContent>
                      {(cover.lines ?? []).map((l, i) => (
                        <div key={i} className="flex gap-2 items-center mb-1">
                          <InputBorderless className="flex-[2]" value={l.label} onChange={(e) => updateLine(i, "label", e.target.value)} placeholder="Label" aria-label={`Custom line ${i + 1} label`} style={inputStyle} />
                          <InputBorderless className="flex-[3]" value={l.value} onChange={(e) => updateLine(i, "value", e.target.value)} placeholder="Value" aria-label={`Custom line ${i + 1} value`} style={inputStyle} />
                          <Button variant="ghost" size="icon-xs" onClick={() => removeLine(i)} aria-label="Remove line"><XIcon weight="regular" /></Button>
                        </div>
                      ))}
                      <Button variant="outline" size="xs" onClick={addLine} className="mt-1"><PlusIcon weight="regular" /> Add line</Button>
                    </FieldContent>
                  </Field>
                  <Field>
                    <FieldLabel>Font Family</FieldLabel>
                    <FieldContent><FontFamilyPicker value={cover.fontFamily} onChange={(v) => updateCover({ fontFamily: v })} /></FieldContent>
                  </Field>
                </FieldGroup>
              )}
            </section>

            <section className="rounded-xl border border-border/60 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ImageIcon className="size-4" />
                  <Label htmlFor="dd-compression" className="font-medium">Image Compression</Label>
                </div>
                <Switch
                  id="dd-compression"
                  checked={!!pdfOptions.imageCompression?.enabled}
                  onCheckedChange={(c) => setPdfOptions((p) => ({ ...p, imageCompression: { enabled: c, level: p.imageCompression?.level ?? 70 } }))}
                />
              </div>
              {!!pdfOptions.imageCompression?.enabled && (
                <div className="flex flex-col gap-2 pl-6">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Quality</span>
                    <span className="text-xs font-medium">{pdfOptions.imageCompression.level ?? 70}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={100}
                    value={pdfOptions.imageCompression.level ?? 70}
                    onChange={(e) => setPdfOptions((p) => ({ ...p, imageCompression: { enabled: true, level: parseInt(e.target.value, 10) || 70 } }))}
                    className="w-full h-1.5 accent-foreground cursor-pointer rounded-full appearance-none bg-neutral-200 dark:bg-neutral-700 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-foreground [&::-webkit-slider-thumb]:shadow-sm"
                  />
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>Smaller file</span>
                    <span>Better quality</span>
                  </div>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Lower quality reduces file size. Applies to images in the exported PDF.
              </p>
            </section>
          </div>

          {/* Preview column */}
          <aside className="hidden md:flex flex-col rounded-xl border border-border/60 bg-muted/20 p-3 gap-2 min-h-0">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Preview</span>
            </div>
            <div className="overflow-y-auto min-h-0 flex-1 py-2">
              <CoverPreview pdfOptions={{ ...pdfOptions }} previewKey={previewKey} />
            </div>
            <p className="text-[11px] text-muted-foreground/70 px-1">Rendered with the actual PDF engine.</p>
          </aside>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleDownload} disabled={disabled}>
            Download
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
