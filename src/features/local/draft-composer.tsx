import { useRef, useState } from "react"
import { ArrowUpIcon, PaperclipIcon, SpinnerGapIcon, XIcon } from "@underleaf/document-export/product-icons"
import { LOCAL_AGENT_ATTACHMENTS_MAX, LOCAL_AGENT_PROMPT_MAX } from "@underleaf/contracts/agent/local-agent"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { desktopApp, type AgentAttachment } from "@/lib/desktop-app"
import { libraryFile } from "./library-route"
import { createLocalDocument } from "./local-home-client"

export function DraftComposer({ disabled, onBusy }: { disabled: boolean; onBusy(busy: boolean): void }) {
  const [brief, setBrief] = useState("")
  const [files, setFiles] = useState<File[]>([])
  const [details, setDetails] = useState(false)
  const [audience, setAudience] = useState("")
  const [length, setLength] = useState("")
  const [sending, setSending] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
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
      const prompt = [brief.trim(), audience.trim() && 'Audience: ' + audience.trim(), length.trim() && 'Length: ' + length.trim()].filter(Boolean).join('\n')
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
  return (
    <div className="mr-auto min-w-0 flex-1 rounded-lg border border-line bg-background p-1 text-ui focus-within:border-brand"
      onDragOver={event => { event.preventDefault(); event.stopPropagation() }}
      onDrop={event => { event.preventDefault(); event.stopPropagation(); if (!disabled && event.dataTransfer.files.length) add(event.dataTransfer.files) }}>
      {files.length > 0 && <div className="flex max-h-16 flex-wrap gap-1 overflow-auto px-1">
        {files.map((file, i) => <button key={i} disabled={disabled} aria-label={`Remove ${file.name}`} className="flex max-w-40 items-center gap-1 rounded-md bg-fill-hover px-2 py-1 text-xs" onClick={() => setFiles(files.filter((_, index) => index !== i))}>
          <span className="truncate">{file.name}</span><XIcon className="size-3 shrink-0" />
        </button>)}
      </div>}
      <div className="flex items-center gap-1">
        <input hidden multiple type="file" ref={picker} onChange={event => { if (event.target.files) add(event.target.files); event.target.value = "" }} />
        <Button variant="ghost" size="icon-sm" aria-label="Attach files" disabled={disabled} onClick={() => picker.current?.click()}><PaperclipIcon className="size-4" /></Button>
        <textarea ref={field} rows={1} disabled={disabled} aria-label="Draft with Chipi" placeholder="Describe a draft for Chipi…" className="max-h-24 min-w-0 flex-1 resize-none select-text bg-transparent py-1 outline-none [field-sizing:content]"
          value={brief} maxLength={LOCAL_AGENT_PROMPT_MAX - 400} onChange={event => setBrief(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void start() }
          }} />
        <Button variant="brand" size="icon-sm" disabled={disabled || !brief.trim()} aria-label="Start draft" title="Start draft" onClick={() => void start()}>
          {sending ? <SpinnerGapIcon className="size-4 animate-spin" /> : <ArrowUpIcon className="size-4" />}
        </Button>
      </div>
      {details ? <div className="flex gap-2 p-1">
        <input className="min-w-0 flex-1 rounded-md bg-fill-hover px-2 py-1" aria-label="Audience" placeholder="Who’s reading?" maxLength={180} value={audience} onChange={e => setAudience(e.target.value)} />
        <input className="min-w-0 flex-1 rounded-md bg-fill-hover px-2 py-1" aria-label="Length" placeholder="How long?" maxLength={90} value={length} onChange={e => setLength(e.target.value)} />
      </div> : brief.trim() && <button className="px-2 pb-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => setDetails(true)}>Add audience and length</button>}
    </div>
  )
}
