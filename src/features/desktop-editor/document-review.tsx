import { useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CaretLeftIcon, CaretRightIcon, ChatCircleTextIcon } from '@underleaf/document-export/product-icons';
import { useEditorRef } from 'platejs/react';
import { toast } from 'sonner';
import { AskAgentContext } from '@/features/local-agent/ask-agent-context';
import { chipiRequest, loadSendToChipi, saveSendToChipi } from '@/features/local-agent/comment-request';
import { useEditorRequests } from '@/features/local-agent/editor-requests';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { readEditorSelection, type EditorSelection } from '@/editor/read-selection';
import { jumpToBlock } from '@/features/block-jump/block-jump';
import { desktopApp } from '@/lib/desktop-app';
import { ChangeReview, netChanges } from './change-review';
import { useAgentActivity } from './agent-activity';
import { MarginComments } from './margin-comments';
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
export type Submit = (request: Request, sendToChipi?: boolean) => Promise<boolean>;

function Composer({
  anchor,
  submit,
  sendToChipi,
  onSendToChipiChange,
}: {
  anchor: Request;
  submit: Submit;
  sendToChipi: boolean;
  onSendToChipiChange: (next: boolean) => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const label = anchor.threadId ? 'Reply' : 'Comment';
  const agent = useContext(AskAgentContext);
  const explicitAsk = Boolean(agent && chipiRequest(text));
  const willAsk = Boolean(agent && (explicitAsk || sendToChipi));
  const post = async () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    if (await submit({ ...anchor, text }, willAsk)) setText('');
    setBusy(false);
  };
  return (
    <div className="space-y-1.5">
      <textarea
        aria-label={label}
        placeholder={agent ? `${label} or ask @Chipi…` : `${label}…`}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void post();
          }
        }}
        rows={2}
        maxLength={8000}
        className="w-full resize-y rounded-lg border border-line bg-background p-2 text-xs leading-relaxed outline-none placeholder:text-muted-foreground focus:border-brand/60"
        value={text}
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="flex items-center justify-between gap-2">
        {agent ? (
          <label className="flex cursor-pointer select-none items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <input
              type="checkbox"
              checked={sendToChipi}
              onChange={(event) => onSendToChipiChange(event.target.checked)}
              className="size-3.5 rounded border-line accent-brand"
            />
            <span>Send to Chipi</span>
          </label>
        ) : (
          <span />
        )}
        <Button
          size="sm"
          variant={willAsk ? 'brand' : 'secondary'}
          type="button"
          className="h-7 px-2.5 text-xs"
          disabled={busy || !text.trim()}
          onClick={post}
        >
          {willAsk ? 'Ask Chipi' : label}
        </Button>
      </div>
    </div>
  );
}

function Discussion({
  thread,
  submit,
  sendToChipi,
  onSendToChipiChange,
}: {
  thread: Thread;
  submit: Submit;
  sendToChipi: boolean;
  onSendToChipiChange: (next: boolean) => void;
}) {
  const { threadId, replacement } = thread;
  return (
    <article className="space-y-2 border-t border-line py-3">
      <button
        type="button"
        className="line-clamp-2 w-full border-l-2 border-brand/70 pl-2 text-left text-xs text-muted-foreground hover:text-foreground"
        onClick={() => {
          if (!jumpToBlock(thread.blockId)) toast.info('This block was removed.');
        }}
      >
        {thread.quote || 'Go to block'}
      </button>
      <div className="space-y-2">
        {thread.messages.map((message, index) => (
          <div key={index} className="space-y-0.5 text-xs leading-relaxed">
            <div className="flex items-center gap-1.5">
              <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-fill-selected text-2xs font-medium text-brand">
                {(message.author || 'N').slice(0, 1).toUpperCase()}
              </span>
              <strong className="font-medium text-foreground">{message.author}</strong>
            </div>
            <p className="whitespace-pre-wrap pl-5.5 text-foreground/90">{message.text}</p>
          </div>
        ))}
      </div>
      {replacement !== undefined && (
        <p className="whitespace-pre-wrap rounded-lg border border-line bg-fill-hover p-2 text-xs">
          {replacement || 'Delete the selected text'}
        </p>
      )}
      {thread.detached && <p className="text-xs text-muted-foreground">The original passage changed.</p>}
      {!thread.resolved && (
        <>
          <Composer
            anchor={{ action: 'comment_reply', threadId }}
            submit={submit}
            sendToChipi={sendToChipi}
            onSendToChipiChange={onSendToChipiChange}
          />
          <div className="flex justify-end gap-1">
            {replacement === undefined ? (
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => submit({ action: 'comment_resolve', threadId })}>
                Resolve
              </Button>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => submit({ action: 'reject_suggestion', threadId })}
                >
                  Reject
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-7 text-xs"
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

export function DocumentReview({
  path,
  className,
  rightInset = 0,
}: {
  path: string;
  className: string;
  rightInset?: number;
}) {
  const editor = useEditorRef();
  const start = useEditorRequests(path);
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<EditorSelection | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [positions, setPositions] = useState<Record<string, number>>({});
  const [resolved, setResolved] = useState(false);
  const [error, setError] = useState('');
  const [sendToChipi, setSendToChipi] = useState(() => loadSendToChipi(path));
  const updateSendToChipi = (next: boolean) => {
    setSendToChipi(next);
    saveSendToChipi(path, next);
  };
  useEffect(() => {
    setSendToChipi(loadSendToChipi(path));
  }, [path]);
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
            | { unchanged: true }
            | { version: unknown; threads: Thread[]; groups: Group[] };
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
  const submit: Submit = async (request, askAgent = false) => {
    try {
      await flushDesktopSave();
      const result = (await review(path, request)) as { kept?: number; threadId?: string };
      const threadId = result.threadId ?? request.threadId;
      const rawText = typeof request.text === 'string' ? request.text.trim() : '';
      const explicit = chipiRequest(rawText);
      const prompt = explicit ?? (askAgent ? rawText : undefined);
      if (
        start &&
        prompt &&
        typeof threadId === 'string' &&
        (request.action === 'comment_add' || request.action === 'comment_reply')
      ) {
        void start({ prompt, attachments: [] }, threadId).catch((error) => toast.error(String(error)));
      }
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
  const openComments = threads.filter((t) => !t.resolved);
  const comments = openComments.length;
  const count = (groups?.length ?? 0) + comments;
  return (
    <>
      {notice && (
        <div
          role="status"
          style={{ right: rightInset + 12 }}
          className="surface-floating fixed top-14 z-30 max-w-[85vw] truncate rounded-lg px-3 py-2 text-ui print:hidden"
        >
          Agent edited · {notice}
        </div>
      )}
      {(latest || comments > 0) &&
        !open &&
        createPortal(
          <aside
            aria-label={latest ? 'Review changes' : 'Review comments'}
            style={{ right: rightInset + 12 }}
            className="native-toolbar fixed bottom-16 z-30 flex max-w-[94vw] flex-wrap items-center gap-0.5 text-ui print:hidden"
          >
            {latest && (
              <>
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
              </>
            )}
            {latest && comments > 0 && <span aria-hidden className="mx-1 h-4 w-px bg-line" />}
            {comments > 0 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setResolved(false);
                  setSelection(null);
                  setOpen(true);
                  const first = openComments[0];
                  if (first) jumpToBlock(first.blockId);
                }}
              >
                <ChatCircleTextIcon className="size-3.5 text-brand" />
                <span>
                  Review {comments} comment{comments === 1 ? '' : 's'}
                </span>
              </Button>
            )}
          </aside>,
          document.body,
        )}
      <MarginComments
        threads={threads}
        rightInset={rightInset}
        render={(thread) => (
          <Discussion
            thread={thread}
            submit={submit}
            sendToChipi={sendToChipi}
            onSendToChipiChange={updateSendToChipi}
          />
        )}
      />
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
              title={comments ? `Review ${comments} open comment${comments === 1 ? '' : 's'}` : 'Comments and changes'}
            />
          }
        >
          <ChatCircleTextIcon className="size-4" />
          {comments ? (
            <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-brand px-1 text-center text-2xs leading-4 text-brand-foreground">
              {comments}
            </span>
          ) : count > 0 ? (
            <span className="absolute right-1 top-1 size-1.5 rounded-full bg-brand" />
          ) : null}
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="max-h-[75vh] w-[min(22rem,92vw)] overflow-auto rounded-xl p-3 text-ui wrap-anywhere"
        >
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-medium">Comments and changes</h2>
            <Button variant="ghost" size="sm" className="h-7 text-xs" aria-pressed={resolved} onClick={() => setResolved(!resolved)}>
              {resolved ? 'Back' : 'Resolved'}
            </Button>
          </div>
          {error && <p role="alert" className="mb-2 text-xs text-destructive">{error}</p>}
          {!resolved && (
            <div className="mb-3">
              {selection && selection.blockIds.length === 1 && !selection.truncated ? (
                <>
                  <p className="mb-2 line-clamp-2 border-l-2 border-brand/60 pl-2 text-xs text-muted-foreground">{selection.text}</p>
                  <Composer
                    submit={submit}
                    sendToChipi={sendToChipi}
                    onSendToChipiChange={updateSendToChipi}
                    anchor={{ action: 'comment_add', blockId: selection.blockIds[0], quote: selection.text }}
                  />
                </>
              ) : selection || !count ? (
                <p className="text-xs text-muted-foreground">Select text within one block to leave a comment.</p>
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
              <Discussion
                key={thread.threadId}
                thread={thread}
                submit={submit}
                sendToChipi={sendToChipi}
                onSendToChipiChange={updateSendToChipi}
              />
            ))}
          {resolved && !threads.some((t) => t.resolved) && <p className="text-xs text-muted-foreground">No resolved comments.</p>}
        </PopoverContent>
      </Popover>
    </>
  );
}
