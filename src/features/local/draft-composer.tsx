import { useEffect, useRef, useState } from "react"
import { ArrowUpIcon, PaperclipIcon, SlidersHorizontalIcon, SpinnerGapIcon, XIcon } from "@underleaf/document-export/product-icons"
import { LOCAL_AGENT_ATTACHMENTS_MAX, LOCAL_AGENT_PROMPT_MAX } from "@underleaf/contracts/agent/local-agent"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { desktopApp, type AgentAttachment } from "@/lib/desktop-app"
import { cn } from "@/lib/utils"
import { libraryFile } from "./library-route"
import { createLocalDocument } from "./local-home-client"

const DRAFT_PREFS_KEY = "underleaf:draft-preferences"
const AUDIENCE_CHOICES = ["General audience", "Technical team", "Academic", "Executive"] as const
const LENGTH_CHOICES = ["1–2 pages", "4–6 pages", "Extensive"] as const

function loadDraftPrefs(): { audience: string; length: string } {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_PREFS_KEY) ?? "{}")
    return {
      audience: typeof raw?.audience === "string" ? raw.audience.slice(0, 180) : "",
      length: typeof raw?.length === "string" ? raw.length.slice(0, 90) : "",
    }
  } catch {
    return { audience: "", length: "" }
  }
}

function saveDraftPrefs(audience: string, length: string) {
  try {
    localStorage.setItem(DRAFT_PREFS_KEY, JSON.stringify({ audience: audience.trim(), length: length.trim() }))
  } catch {
    // Private windows: ignore persistence errors.
  }
}

export function DraftComposer({ disabled, onBusy }: { disabled: boolean; onBusy(busy: boolean): void }) {
  const [brief, setBrief] = useState("")
  const [files, setFiles] = useState<File[]>([])
  const [details, setDetails] = useState(false)
  const [audience, setAudience] = useState(() => loadDraftPrefs().audience)
  const [length, setLength] = useState(() => loadDraftPrefs().length)
  const [sending, setSending] = useState(false)
  const [dragging, setDragging] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    saveDraftPrefs(audience, length)
  }, [audience, length])

  const app = desktopApp()
  if (!app?.takeDraft || !app.agents?.attach || !app.openEditor) return null
  const { openEditor, agents: { attach } } = app

  const add = (incoming: FileList) => {
    if (incoming.length + files.length > LOCAL_AGENT_ATTACHMENTS_MAX) return toast.error(`Attach up to ${LOCAL_AGENT_ATTACHMENTS_MAX} files.`)
    if ([...incoming].some(file => file.size > 25 * 1024 * 1024)) return toast.error("Choose files up to 25 MB each.")
    setFiles([...files, ...incoming])
    field.current?.focus()
  }

  const start = async () => {
    if (!brief.trim() || disabled || sending) return
    setSending(true)
    onBusy(true)
    try {
      const prompt = [
        brief.trim(),
        audience.trim() && `Audience: ${audience.trim()}`,
        length.trim() && `Length: ${length.trim()}`,
      ].filter(Boolean).join("\n")
      const doc = await createLocalDocument("Untitled")
      const attachments: AgentAttachment[] = []
      for (const file of files) attachments.push(await attach(libraryFile(doc.url), file.name, file.type, await file.arrayBuffer()))
      await openEditor(new URL(doc.url, window.location.origin).href, { draft: { prompt, attachments } })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    } finally {
      setSending(false)
      onBusy(false)
    }
  }

  const hasPrefs = Boolean(audience.trim() || length.trim())

  return (
    <section aria-label="Start a document with Chipi" className="mx-auto w-full max-w-2xl pb-5 pt-1">
      <div className="mb-2.5 flex items-baseline justify-between gap-3 px-0.5">
        <h3 className="font-title text-xl font-normal tracking-tight text-foreground">What are we writing today?</h3>
        <span className="text-xs text-muted-foreground">Drop files or describe a draft</span>
      </div>
      <div
        className={cn(
          "rounded-2xl border border-line bg-card p-2 shadow-xs transition-[border-color,box-shadow] focus-within:border-brand/60 focus-within:ring-2 focus-within:ring-brand/15",
          dragging && "border-brand ring-2 ring-brand/25",
        )}
        onDragOver={(event) => {
          event.preventDefault()
          event.stopPropagation()
          if (!disabled && event.dataTransfer.types.includes("Files")) setDragging(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          event.stopPropagation()
          setDragging(false)
          if (!disabled && event.dataTransfer.files.length) add(event.dataTransfer.files)
        }}
      >
        {files.length > 0 && (
          <div className="mb-1.5 flex max-h-20 flex-wrap gap-1.5 overflow-auto px-1 pt-0.5">
            {files.map((file, i) => (
              <button
                key={`${file.name}-${i}`}
                type="button"
                disabled={disabled}
                aria-label={`Remove ${file.name}`}
                className="flex max-w-48 items-center gap-1 rounded-lg border border-line bg-fill-hover px-2 py-1 text-xs text-foreground hover:bg-fill-pressed"
                onClick={() => setFiles(files.filter((_, index) => index !== i))}
              >
                <PaperclipIcon className="size-3 shrink-0 text-muted-foreground" />
                <span className="truncate">{file.name}</span>
                <XIcon className="size-3 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={field}
          rows={2}
          disabled={disabled}
          aria-label="Draft with Chipi"
          placeholder="Describe a report, paper, memo, or brief…"
          className="max-h-36 min-h-12 w-full resize-none select-text bg-transparent px-2 py-1 text-sm leading-relaxed text-foreground outline-none placeholder:text-muted-foreground [field-sizing:content]"
          value={brief}
          maxLength={LOCAL_AGENT_PROMPT_MAX - 400}
          onChange={(event) => setBrief(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void start()
            }
          }}
        />
        {details && (
          <div className="mt-1 space-y-2.5 rounded-xl bg-desk/60 p-2.5 text-xs">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">Who is this for?</span>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setDetails(false)}
                >
                  Skip
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {AUDIENCE_CHOICES.map((choice) => {
                  const active = audience === choice
                  return (
                    <button
                      key={choice}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setAudience(active ? "" : choice)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 transition-colors",
                        active ? "border-brand/50 bg-fill-selected text-foreground font-medium" : "border-line bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {choice}
                    </button>
                  )
                })}
              </div>
              <input
                className="w-full rounded-lg border border-line bg-background px-2.5 py-1.5 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-brand/60"
                aria-label="Audience"
                placeholder="Who’s reading?"
                maxLength={180}
                value={audience}
                onChange={(e) => setAudience(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <span className="block font-medium text-foreground">How detailed should it be?</span>
              <div className="flex flex-wrap gap-1.5">
                {LENGTH_CHOICES.map((choice) => {
                  const active = length === choice
                  return (
                    <button
                      key={choice}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setLength(active ? "" : choice)}
                      className={cn(
                        "rounded-full border px-2.5 py-1 transition-colors",
                        active ? "border-brand/50 bg-fill-selected text-foreground font-medium" : "border-line bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {choice}
                    </button>
                  )
                })}
              </div>
              <input
                className="w-full rounded-lg border border-line bg-background px-2.5 py-1.5 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-brand/60"
                aria-label="Length"
                placeholder="How long?"
                maxLength={90}
                value={length}
                onChange={(e) => setLength(e.target.value)}
              />
            </div>
          </div>
        )}
        <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
          <div className="flex min-w-0 items-center gap-1">
            <input
              hidden
              multiple
              type="file"
              ref={picker}
              onChange={(event) => {
                if (event.target.files) add(event.target.files)
                event.target.value = ""
              }}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Attach files"
              title="Attach reference files"
              disabled={disabled}
              className="text-muted-foreground hover:text-foreground"
              onClick={() => picker.current?.click()}
            >
              <PaperclipIcon className="size-4" />
            </Button>
            <button
              type="button"
              disabled={disabled}
              aria-expanded={details}
              onClick={() => setDetails((open) => !open)}
              className={cn(
                "flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs transition-colors hover:bg-fill-hover",
                details || hasPrefs ? "text-foreground font-medium" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <SlidersHorizontalIcon className="size-3.5" />
              <span>{hasPrefs ? [audience, length].filter(Boolean).join(" · ") : "Add audience and length"}</span>
            </button>
          </div>
          <Button
            variant="brand"
            size="sm"
            className="h-8 gap-1.5 rounded-full px-3"
            disabled={disabled || !brief.trim()}
            aria-label="Start draft"
            title="Start draft"
            onClick={() => void start()}
          >
            {sending ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <ArrowUpIcon className="size-3.5" />}
            <span>Start writing</span>
          </Button>
        </div>
      </div>
    </section>
  )
}
