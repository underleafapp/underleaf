import { ChangeReview } from './change-review'
import { AgentActivity } from './agent-activity'
import { MarginComments } from './margin-comments'
import { ChatCircleTextIcon } from '@phosphor-icons/react'
import { useEditorRef } from 'platejs/react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { readEditorSelection, type EditorSelection } from '@/editor/read-selection'
import { jumpToBlock } from '@/features/block-jump/block-jump'
import { desktopApp } from '@/lib/desktop-app'
import { flushDesktopSave } from './use-desktop-room'

export interface Group {
  commits?: number
  latest?: string[]
  reviewId: string
  label: string
  changes: { id: string; before?: string; after?: string }[]
  settings?: boolean
  truncated?: boolean
}

export interface Thread {
  threadId: string
  blockId: string
  quote: string
  detached: boolean
  resolved: boolean
  replacement?: string
  messages: { author: string; text: string }[]
}
type Request = Record<string, unknown>
export type Submit = (request: Request) => Promise<boolean>

function Composer({ anchor, submit }: { anchor: Request; submit: Submit }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const label = anchor.threadId ? 'Reply' : 'Comment'
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        if (await submit({ ...anchor, text })) setText('')
        setBusy(false)
      }}
    >
      <textarea
        aria-label={label}
        placeholder={label + '…'}
        rows={2}
        maxLength={8000}
        className="min-w-0 flex-1 resize-y rounded-md border bg-transparent p-2 text-sm"
        value={text}
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
      />
      <Button size="sm" type="submit" disabled={busy || !text.trim()}>
        {label}
      </Button>
    </form>
  )
}

function Discussion({ thread, submit }: { thread: Thread; submit: Submit }) {
  const { threadId, replacement } = thread
  return (
    <article className="space-y-2 border-t py-3">
      <button
        className="line-clamp-3 w-full border-l-2 border-brand pl-2 text-left text-muted-foreground hover:text-foreground"
        onClick={() => {
          if (!jumpToBlock(thread.blockId)) toast.info('This block was removed.')
        }}
      >
        {thread.quote || 'Go to block'}
      </button>
      {thread.messages.map((message, index) => (
        <p key={index} className="whitespace-pre-wrap">
          <strong className="mr-2 font-medium">{message.author}</strong>
          {message.text}
        </p>
      ))}
      {replacement !== undefined && (
        <p className="whitespace-pre-wrap rounded-md bg-fill-hover p-2">
          {replacement || 'Delete the selected text'}
        </p>
      )}
      {thread.detached && <p className="text-muted-foreground">The original passage changed.</p>}
      {!thread.resolved && (
        <>
          <Composer anchor={{ action: 'comment_reply', threadId }} submit={submit} />
          <div className="flex justify-end gap-1">
            {replacement === undefined ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => submit({ action: 'comment_resolve', threadId })}
              >
                Resolve
              </Button>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => submit({ action: 'reject_suggestion', threadId })}
                >
                  Reject
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={thread.detached}
                  onClick={() => submit({ action: 'accept_suggestion', threadId })}
                >
                  Accept
                </Button>
              </>
            )}
          </div>
        </>
      )}
    </article>
  )
}

function Changes({ group, submit }: { group: Group; submit: Submit }) {
  const { reviewId } = group
  return (
    <article className="space-y-2 border-t py-3">
      <details>
        <summary className="cursor-pointer font-medium">{group.label}</summary>
        {group.changes.map(({ id, before, after }, index) => (
          <button
            key={index}
            className="my-2 block w-full space-y-1 whitespace-pre-wrap text-left"
            onClick={() => {
              if (!jumpToBlock(id)) toast.info('This block was removed.')
            }}
          >
            {before && <del className="block text-muted-foreground">{before}</del>}
            {after && <ins className="block bg-brand/10 no-underline">{after}</ins>}
          </button>
        ))}
        {group.settings && <p>Document settings changed.</p>}
        {group.truncated && <p>See version history for the complete changes.</p>}
      </details>
      <div className="flex justify-end gap-1">
        <Button variant="ghost" size="sm" onClick={() => submit({ action: 'review_undo', reviewId })}>
          Undo edits
        </Button>
        <Button variant="secondary" size="sm" onClick={() => submit({ action: 'review_accept', reviewId })}>
          Accept
        </Button>
      </div>
    </article>
  )
}

export function DocumentReview({ path, className }: { path: string; className: string }) {
  const editor = useEditorRef()
  const [open, setOpen] = useState(false)
  const [selection, setSelection] = useState<EditorSelection | null>(null)
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [threads, setThreads] = useState<Thread[]>([])
  const [resolved, setResolved] = useState(false)
  const [error, setError] = useState('')
  const review = desktopApp()?.editor?.review
  const [version, refresh] = useState(0)
  useEffect(() => {
    if (!review) return
    let stopped = false
    let timer: number
    let stamp: unknown
    const load = async () => {
      try {
        if (!document.hidden) {
          const data = (await review(path, { action: 'comment_list', version: stamp })) as
            { unchanged: true } | { version: unknown; threads: Thread[]; groups: Group[] }
          if (!stopped) {
            if (!('unchanged' in data)) {
              stamp = data.version
              setThreads(data.threads)
              setGroups(data.groups)
            }
            setError('')
          }
        }
      } catch (err) {
        if (!stopped) setError(String(err))
      }
      if (!stopped) timer = window.setTimeout(load, open ? 1500 : 2500)
    }
    void load()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [path, review, version, open])
  useEffect(() => {
    const comment = () => {
      const selected = readEditorSelection(editor)
      if (!selected) return
      setSelection(selected)
      setResolved(false)
      setOpen(true)
    }
    const keys = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.altKey &&
        event.code === 'KeyM' &&
        (event.target as Element)?.closest?.('[data-slate-editor]')
      ) {
        event.preventDefault()
        comment()
      }
    }
    window.addEventListener('underleaf-comment', comment)
    window.addEventListener('keydown', keys, true)
    return () => {
      window.removeEventListener('underleaf-comment', comment)
      window.removeEventListener('keydown', keys, true)
    }
  }, [editor])
  if (!review) return null
  const submit: Submit = async (request) => {
    try {
      await flushDesktopSave()
      const result = (await review(path, request)) as { kept?: number }
      if (result.kept) toast.info('Kept blocks or settings that changed since the agent edited them.')
      refresh((v) => v + 1)
      return true
    } catch (err) {
      toast.error(String(err))
      return false
    }
  }
  const count = (groups?.length ?? 0) + threads.filter((t) => !t.resolved).length
  return (
    <>
      {groups && <AgentActivity group={groups[0]} />}
      {groups?.[0] && !open && <ChangeReview key={groups[0].reviewId} group={groups[0]} submit={submit} />}
      <MarginComments threads={threads} render={(thread) => <Discussion thread={thread} submit={submit} />} />
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) setSelection(readEditorSelection(editor))
          setOpen(next)
        }}
      >
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className={className + ' relative'}
              aria-label={`Comments and changes (${count} open)`}
              title="Comments and changes"
            />
          }
        >
          <ChatCircleTextIcon className="size-4" />
          {count > 0 && <span className="absolute right-1 top-1 size-1.5 rounded-full bg-brand" />}
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="max-h-[75vh] w-[min(22rem,92vw)] overflow-auto text-sm wrap-anywhere"
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-medium">Comments and changes</h2>
            <Button variant="ghost" size="sm" aria-pressed={resolved} onClick={() => setResolved(!resolved)}>
              {resolved ? 'Back' : 'Resolved'}
            </Button>
          </div>
          {error && <p role="alert">{error}</p>}
          {!resolved && (
            <div className="mb-3">
              {selection && selection.blockIds.length === 1 && !selection.truncated ? (
                <>
                  <p className="mb-2 line-clamp-2 text-muted-foreground">{selection.text}</p>
                  <Composer
                    submit={submit}
                    anchor={{ action: 'comment_add', blockId: selection.blockIds[0], quote: selection.text }}
                  />
                </>
              ) : (
                <p className="text-muted-foreground">Select text within one block to leave a comment.</p>
              )}
            </div>
          )}
          {!resolved &&
            groups?.map((group) => <Changes key={group.reviewId} group={group} submit={submit} />)}
          {threads
            .filter((t) => t.resolved === resolved)
            .map((thread) => (
              <Discussion key={thread.threadId} thread={thread} submit={submit} />
            ))}
          {resolved && !threads.some((t) => t.resolved) && <p>No resolved comments.</p>}
        </PopoverContent>
      </Popover>
    </>
  )
}
