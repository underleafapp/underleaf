import { useEffect, useMemo, useState } from 'react';
import { ChatCircleTextIcon } from '@underleaf/document-export/product-icons';
import { useEditorRef } from 'platejs/react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { syncSelection } from '@/components/editor/plugins/selection-sync-plugin';
import { readEditorSelection } from '@/editor/read-selection';
import { loadSendToChipi, saveSendToChipi } from '@/features/local-agent/comment-request';
import { desktopApp } from '@/lib/desktop-app';
import { Composer, Discussion, type SendToChipi } from './comment-thread';
import { MarginComments } from './margin-comments';
import { useReviewFile } from './use-review-file';

/**
 * Private comments on the document. They are written and read in the margin, level with the words they are about;
 * the header's button lists them all.
 */
export function DocumentComments({ path, className, rightInset = 0 }: { path: string; className: string; rightInset?: number }) {
  const editor = useEditorRef();
  const { threads, error, submit } = useReviewFile(path);
  const [open, setOpen] = useState(false);
  const [resolved, setResolved] = useState(false);
  const [draft, setDraft] = useState<{ blockId: string; quote: string }>();
  const [send, setSend] = useState(() => loadSendToChipi(path));
  const sendToChipi: SendToChipi = useMemo(() => ({
    value: send,
    onChange: (next) => { setSend(next); saveSendToChipi(path, next); },
  }), [path, send]);

  useEffect(() => {
    const comment = () => {
      const selected = readEditorSelection(editor);
      if (!selected || selected.blockIds.length !== 1 || selected.truncated) {
        toast.info('Select words in one paragraph to comment on them.');
        return;
      }
      setOpen(false);
      setDraft({ blockId: selected.blockIds[0]!, quote: selected.text });
    };
    const keys = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.altKey && event.code === 'KeyM' && (event.target as Element)?.closest?.('[data-slate-editor]')) {
        event.preventDefault();
        // This listener runs before the editor's own, so words selected a moment ago may not have reached it yet.
        syncSelection(editor);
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

  if (!desktopApp()?.editor?.review) return null;
  const openCount = threads.filter((thread) => !thread.resolved).length;
  const shown = threads.filter((thread) => thread.resolved === resolved);
  return (
    <>
      <MarginComments
        threads={threads}
        rightInset={rightInset}
        draft={draft}
        composer={draft && (
          <Composer
            key={`${draft.blockId}:${draft.quote}`}
            focused
            submit={submit}
            sendToChipi={sendToChipi}
            anchor={{ action: 'comment_add', ...draft }}
            onDone={() => setDraft(undefined)}
          />
        )}
        render={(thread) => <Discussion thread={thread} submit={submit} sendToChipi={sendToChipi} />}
      />
      <Popover open={open} onOpenChange={(next) => { if (next) setResolved(false); setOpen(next); }}>
        <PopoverTrigger
          render={<Button variant="ghost" size="icon-sm" className={`${className} relative`} aria-label={openCount ? `Comments (${openCount} open)` : 'Comments'} title="Comments" />}
        >
          <ChatCircleTextIcon className="size-4" />
          {openCount > 0 && (
            <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-brand px-1 text-center text-2xs leading-4 text-brand-foreground">{openCount}</span>
          )}
        </PopoverTrigger>
        <PopoverContent align="end" className="max-h-[75vh] w-[min(22rem,92vw)] overflow-auto rounded-xl p-3 text-ui wrap-anywhere">
          <div className="flex min-h-7 items-center justify-between">
            <h2 className="font-medium">{resolved ? 'Resolved comments' : 'Comments'}</h2>
            {(resolved || threads.some((thread) => thread.resolved)) && (
              <Button variant="ghost" size="sm" onClick={() => setResolved(!resolved)}>{resolved ? 'Show Open' : 'Show Resolved'}</Button>
            )}
          </div>
          {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
          {shown.map((thread) => (
            <div key={thread.threadId} className="mt-2.5 border-t border-line pt-3">
              <Discussion quoted thread={thread} submit={submit} sendToChipi={sendToChipi} />
            </div>
          ))}
          {shown.length === 0 && (
            <p className="mt-1 text-ui text-muted-foreground">
              {resolved ? 'No resolved comments.' : 'Select some words, then choose Comment to write one beside them.'}
            </p>
          )}
        </PopoverContent>
      </Popover>
    </>
  );
}
