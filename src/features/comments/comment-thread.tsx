import { useContext, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { jumpToBlock } from '@/features/block-jump/block-jump';
import { AskAgentContext } from '@/features/local-agent/ask-agent-context';
import { chipiRequest } from '@/features/local-agent/comment-request';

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

/** Whether what is written also goes to Chipi, remembered for the document. */
export interface SendToChipi { value: boolean; onChange: (next: boolean) => void }

/** The box a comment or a reply is written in. Cancel shows for a new comment, which has nothing else around it. */
export function Composer({ anchor, submit, sendToChipi, onDone, focused = false }: {
  anchor: Request;
  submit: Submit;
  sendToChipi: SendToChipi;
  /** Puts a new comment's box away, when it is sent or cancelled. */
  onDone?: () => void;
  focused?: boolean;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  // The menu the comment was asked from gives the keyboard back to the page as it closes: take it after that.
  useEffect(() => {
    if (!focused) return;
    box.current?.focus({ preventScroll: true });
    const timer = window.setTimeout(() => box.current?.focus({ preventScroll: true }), 60);
    return () => window.clearTimeout(timer);
  }, [focused]);
  const label = anchor.threadId ? 'Reply' : 'Comment';
  const agent = useContext(AskAgentContext);
  const willAsk = Boolean(agent && (chipiRequest(text) || sendToChipi.value));
  const post = async () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    const sent = await submit({ ...anchor, text }, willAsk);
    setBusy(false);
    if (!sent) return;
    setText('');
    onDone?.();
  };
  return (
    <div className="space-y-2">
      <Textarea
        ref={box}
        aria-label={label}
        placeholder={agent ? `${label} or ask @Chipi…` : `${label}…`}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && onDone) {
            event.preventDefault();
            event.stopPropagation();
            onDone();
          }
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void post();
          }
        }}
        rows={1}
        maxLength={8000}
        className="field-sizing-content max-h-48 min-h-8 w-full resize-none"
        value={text}
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="flex items-center justify-end gap-1.5">
        {agent && (
          <label className="mr-auto flex cursor-default select-none items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <input
              type="checkbox"
              checked={sendToChipi.value}
              onChange={(event) => sendToChipi.onChange(event.target.checked)}
              className="size-3.5 rounded border-line accent-brand"
            />
            <span>Send to Chipi</span>
          </label>
        )}
        {onDone && <Button size="sm" variant="outline" type="button" disabled={busy} onClick={onDone}>Cancel</Button>}
        <Button size="sm" variant={onDone || willAsk ? 'brand' : 'secondary'} type="button" disabled={busy || !text.trim()} onClick={post}>
          {willAsk ? 'Ask Chipi' : label}
        </Button>
      </div>
    </div>
  );
}

export function Message({ author, text, clamp = false }: { author: string; text: string; clamp?: boolean }) {
  return (
    <div className="space-y-0.5 text-ui leading-snug">
      <p className="truncate font-medium text-foreground">{author || 'Note'}</p>
      <p className={clamp ? 'line-clamp-3 whitespace-pre-wrap text-foreground/90' : 'whitespace-pre-wrap text-foreground/90'}>{text}</p>
    </div>
  );
}

/** A comment with its replies, and what can be done with it. */
export function Discussion({ thread, submit, sendToChipi, quoted = false }: {
  thread: Thread;
  submit: Submit;
  sendToChipi: SendToChipi;
  /** Shows the passage too, where the comment is not beside it. */
  quoted?: boolean;
}) {
  const { threadId, replacement } = thread;
  return (
    <article className="space-y-2.5">
      {quoted && (
        <button
          type="button"
          className="line-clamp-2 w-full border-l-2 border-brand/70 pl-2 text-left text-xs text-muted-foreground hover:text-foreground"
          onClick={() => { if (!jumpToBlock(thread.blockId)) toast.info('This block was removed.'); }}
        >
          {thread.quote || 'Go to block'}
        </button>
      )}
      {thread.messages.map((message, index) => <Message key={index} {...message} />)}
      {replacement !== undefined && (
        <p className="whitespace-pre-wrap rounded-lg border border-line bg-fill-hover p-2 text-xs">
          {replacement || 'Delete the selected text'}
        </p>
      )}
      {thread.detached && <p className="text-xs text-muted-foreground">The original passage changed.</p>}
      {!thread.resolved && (
        <>
          <Composer anchor={{ action: 'comment_reply', threadId }} submit={submit} sendToChipi={sendToChipi} />
          <div className="flex justify-end gap-1">
            {replacement === undefined ? (
              <Button variant="ghost" size="sm" onClick={() => submit({ action: 'comment_resolve', threadId })}>Resolve</Button>
            ) : (
              <>
                <Button variant="ghost" size="sm" onClick={() => submit({ action: 'reject_suggestion', threadId })}>Reject</Button>
                <Button variant="secondary" size="sm" disabled={thread.detached} onClick={() => submit({ action: 'accept_suggestion', threadId })}>Accept</Button>
              </>
            )}
          </div>
        </>
      )}
    </article>
  );
}
