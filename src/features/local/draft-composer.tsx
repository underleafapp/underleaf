import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { useRef, useState } from "react"
import { PaperclipIcon, XIcon } from "@underleaf/document-export/product-icons"
import { LOCAL_AGENT_ATTACHMENTS_MAX, LOCAL_AGENT_PROMPT_MAX } from "@underleaf/contracts/agent/local-agent"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { desktopApp, type AgentAttachment } from "@/lib/desktop-app"
import { libraryFile } from "./library-route"
import { createLocalDocument } from "./local-home-client"

/** Whether this app can start a draft: it needs an assistant to write it and a window to open it in. */
export function canDraft(): boolean {
  const app = desktopApp()
  return Boolean(app?.takeDraft && app.agents?.attach && app.openEditor)
}

/** What Chipi should write, with files to work from, who it is for and how long. */
export function DraftComposer({ disabled, onBusy }: { disabled: boolean; onBusy(busy: boolean): void }) {
  const [brief, setBrief] = useState("")
  const [files, setFiles] = useState<File[]>([])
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
    let createdPath: string | undefined
    try {
      const prompt = [brief.trim(), audience.trim() && 'Audience: ' + audience.trim(), length.trim() && 'Length: ' + length.trim()].filter(Boolean).join('\n')
      // Probe each file with a 1-byte read before creating the document without buffering all attachments in RAM.
      await Promise.all(files.map((file) => (typeof file.slice === 'function' ? file.slice(0, 1).arrayBuffer() : Promise.resolve(undefined))))
      const doc = await createLocalDocument("Untitled")
      createdPath = doc.path
      const attachments: AgentAttachment[] = []
      for (const file of files) attachments.push(await attach(libraryFile(doc.url), file.name, file.type, await file.arrayBuffer()))
      await openEditor(new URL(doc.url, window.location.origin).href, { draft: { prompt, attachments } })
    } catch (error) {
      if (createdPath) {
        try {
          await desktopApp()?.library?.trash?.(createdPath)
        } catch {
          toast.error("Could not remove the unfinished draft document.")
        }
      }
      toast.error(error instanceof Error ? error.message : String(error))
    } finally {
      setSending(false)
      onBusy(false)
    }
  }
  return (
    <div className="flex min-w-0 flex-col gap-3 text-ui"
      onDragOver={event => { event.preventDefault(); event.stopPropagation() }}
      onDrop={event => { event.preventDefault(); event.stopPropagation(); if (!disabled && event.dataTransfer.files.length) add(event.dataTransfer.files) }}>
      <div className="ui-composer">
        <textarea ref={field} autoFocus rows={4} disabled={disabled} aria-label="Draft with Chipi" placeholder="Describe a draft for Chipi…" className="max-h-60 w-full resize-none select-text bg-transparent px-2 py-1.5 outline-none [field-sizing:content] min-h-24"
          value={brief} maxLength={LOCAL_AGENT_PROMPT_MAX - 400} onChange={event => setBrief(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void start() }
          }} />
        {files.length > 0 && <div className="flex max-h-16 flex-wrap gap-1 overflow-auto px-1 pb-1">
          {files.map((file, i) => <Button size="xs" variant="secondary" key={i} disabled={disabled} aria-label={`Remove ${file.name}`} className="max-w-40" onClick={() => setFiles(files.filter((_, index) => index !== i))}>
            <span className="truncate">{file.name}</span><XIcon className="size-3 shrink-0" />
          </Button>)}
        </div>}
      </div>
      <div className="flex gap-2">
        <Input className="h-7 flex-1" aria-label="Audience" placeholder="Who’s reading?" maxLength={180} value={audience} onChange={e => setAudience(e.target.value)} />
        <Input className="h-7 flex-1" aria-label="Length" placeholder="How long?" maxLength={90} value={length} onChange={e => setLength(e.target.value)} />
      </div>
      <div className="flex items-center justify-between">
        <input hidden multiple type="file" ref={picker} onChange={event => { if (event.target.files) add(event.target.files); event.target.value = "" }} />
        <Button variant="ghost" size="sm" aria-label="Attach files" disabled={disabled} onClick={() => picker.current?.click()}><PaperclipIcon className="size-4" />Attach</Button>
        <Button variant="brand" size="sm" disabled={disabled || !brief.trim()} onClick={() => void start()}>
          {sending ? <Spinner size="sm" aria-hidden /> : null}Start Draft
        </Button>
      </div>
    </div>
  )
}
