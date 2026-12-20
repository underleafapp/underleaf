import { createPortal } from 'react-dom';
import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react';
import { ChangeReview, netChanges } from './change-review';
import { useAgentActivity } from './agent-activity';
import { MarginComments } from './margin-comments';
import { ChatCircleTextIcon } from '@phosphor-icons/react';
import { useEditorRef } from 'platejs/react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { readEditorSelection, type EditorSelection } from '@/editor/read-selection';
import { jumpToBlock } from '@/features/block-jump/block-jump';
import { desktopApp } from '@/lib/desktop-app';
import { flushDesktopSave } from './use-desktop-room';

export interface Group {
  commits?: number;
  latest?: string[];
  reviewId: string;
  label: string;
  changes: { id: string; before?: string; after?: string }[];
  settings?: boolean;
  truncated?: boolean;
}

export interface Thread {
  threadId: string;
  blockId: string;
  quote: string;
  detached: boolean;
  resolved: boolean;
  replacement?: string;
  messages: { author: string; text: string }[];
}
type Request = Record<string, unknown>;
export type Submit = (request: Request) => Promise<boolean>;

function Composer({ anchor, submit }: { anchor: Request; submit: Submit }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const label = anchor.threadId ? 'Reply' : 'Comment';
  return (
    <div className="flex items-end gap-2">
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
      <Button
        size="sm"
        type="button"
        disabled={busy || !text.trim()}
        onClick={async () => {
          setBusy(true);
          if (await submit({ ...anchor, text })) setText('');
          setBusy(false);
        }}
      >
        {label}
      </Button>
    </div>
  );
}

function Discussion({ thread, submit }: { thread: Thread; submit: Submit }) {
  const { threadId, replacement } = thread;
  return (
    <article className="space-y-2 border-t py-3">
      <button
        className="line-clamp-3 w-full border-l-2 border-brand pl-2 text-left text-muted-foreground hover:text-foreground"
        onClick={() => {
          if (!jumpToBlock(thread.blockId)) toast.info('This block was removed.');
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
              <Button variant="ghost" size="sm" onClick={() => submit({ action: 'comment_resolve', threadId })}>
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
  );
}

export function DocumentReview({ path, className }: { path: string; className: string }) {
  const editor = useEditorRef();
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<EditorSelection | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [positions, setPositions] = useState<Record<string, number>>({});
  const [resolved, setResolved] = useState(false);
  const [error, setError] = useState('');
  const review = desktopApp()?.editor?.review;
  const [version, refresh] = useState(0);
  useEffect(() => {
    if (!review) return;
    let stopped = false;
    let timer: number;
    let stamp: unknown;
    const load = async () => {
      try {
        if (!document.hidden) {
          const data = (await review(path, { action: 'comment_list', version: stamp })) as
            { unchanged: true } | { version: unknown; threads: Thread[]; groups: Group[] };
          if (!stopped) {
            if (!('unchanged' in data)) {
              stamp = data.version;
              setThreads(data.threads);
              setGroups(data.groups);
            }
            setError('');
          }
        }
      } catch (err) {
        if (!stopped) setError(String(err));
      }
      if (!stopped) timer = window.setTimeout(load, open ? 1500 : 2500);
    };
    void load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [path, review, version, open]);
  useEffect(() => {
    const comment = () => {
      const selected = readEditorSelection(editor);
      if (!selected) return;
      setSelection(selected);
      setResolved(false);
      setOpen(true);
    };
    const keys = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.altKey &&
        event.code === 'KeyM' &&
        (event.target as Element)?.closest?.('[data-slate-editor]')
      ) {
        event.preventDefault();
        comment();
      }
    };
    window.addEventListener('underleaf-comment', comment);
    window.addEventListener('keydown', keys, true);
    return () => {
      window.removeEventListener('underleaf-comment', comment);
      window.removeEventListener('keydown', keys, true);
    };
  }, [editor]);
  const { follow, setFollow, notice } = useAgentActivity(groups?.[0]);
  if (!review) return null;
  const submit: Submit = async (request) => {
    try {
      await flushDesktopSave();
      const result = (await review(path, request)) as { kept?: number };
      if (result.kept) toast.info('Kept blocks or settings that changed since the agent edited them.');
      refresh((v) => v + 1);
      return true;
    } catch (err) {
      toast.error(String(err));
      return false;
    }
  };
  const latest = groups?.[0];
  const changes = latest ? netChanges(latest) : [];
  const at = latest ? Math.min(positions[latest.reviewId] ?? 0, changes.length - 1) : -1;
  const navigate = (step: number) => {
    if (!latest || !changes.length) return;
    const next = (at + step + changes.length) % changes.length;
    setPositions({ ...positions, [latest.reviewId]: next });
    jumpToBlock(changes[next].id);
  };
  const count = (groups?.length ?? 0) + threads.filter((t) => !t.resolved).length;
  return (
    <>
      {notice && (
        <div
          role="status"
          className="surface-floating fixed right-3 top-14 z-30 max-w-[85vw] truncate rounded-lg px-3 py-2 text-ui print:hidden"
        >
          Agent edited · {notice}
        </div>
      )}
      {latest &&
        !open &&
        createPortal(
          <aside
            aria-label="Review changes"
            className="native-toolbar fixed right-3 bottom-16 z-30 flex max-w-[94vw] flex-wrap items-center text-ui print:hidden"
          >
            <Button
              size="sm"
              variant="ghost"
              aria-pressed={follow}
              onClick={() => setFollow(!follow)}
              className="aria-pressed:bg-fill-selected"
            >
              {follow ? 'Following agent' : 'Follow agent'}
            </Button>
            <span aria-hidden className="mx-1 h-4 w-px bg-line" />
            {changes.length > 1 && (
              <Button size="icon-sm" variant="ghost" aria-label="Previous change" onClick={() => navigate(-1)}>
                <CaretLeftIcon className="size-4" />
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                navigate(0);
                setResolved(false);
                setSelection(null);
                setOpen(true);
              }}
            >
              Review
              {changes.length > 1 && (
                <span className="tabular-nums text-muted-foreground">
                  {at + 1} / {changes.length}
                </span>
              )}
            </Button>
            {changes.length > 1 && (
              <Button size="icon-sm" variant="ghost" aria-label="Next change" onClick={() => navigate(1)}>
                <CaretRightIcon className="size-4" />
              </Button>
            )}
          </aside>,
          document.body,
        )}
      <MarginComments threads={threads} render={(thread) => <Discussion thread={thread} submit={submit} />} />
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) {
            setResolved(false);
            setSelection(readEditorSelection(editor));
          }
          setOpen(next);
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
          className="max-h-[75vh] w-[min(22rem,92vw)] overflow-auto text-ui wrap-anywhere"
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
              ) : selection || !count ? (
                <p className="text-muted-foreground">Select text within one block to leave a comment.</p>
              ) : null}
            </div>
          )}
          {!resolved &&
            groups?.map((group) => (
              <ChangeReview
                key={group.reviewId}
                group={group}
                submit={submit}
                index={positions[group.reviewId] ?? 0}
                onIndexChange={(index) => setPositions({ ...positions, [group.reviewId]: index })}
              />
            ))}
          {threads
            .filter((t) => t.resolved === resolved)
            .map((thread) => (
              <Discussion key={thread.threadId} thread={thread} submit={submit} />
            ))}
          {resolved && !threads.some((t) => t.resolved) && <p>No resolved comments.</p>}
        </PopoverContent>
      </Popover>
    </>
  );
}
