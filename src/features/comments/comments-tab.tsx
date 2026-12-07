import { useEffect, useState } from 'react';
import { useEditorRef } from 'platejs/react';
import { CheckIcon, ArrowCounterClockwiseIcon, TrashIcon, SparkleIcon } from '@phosphor-icons/react';

import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { cn } from '@/lib/utils';
import { blockById, blockExcerpt } from './comment-blocks';
import { openComments, useCommentsStore, type BlockComment } from './comments-store';

const WORK_THROUGH = 'Work through the open comments on this document: do what each one asks to its block, then mark it done.';
const quiet = 'flex h-6 items-center gap-1 rounded-full px-2 text-xs text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground';

/**
 * Comments: notes left on blocks, for you or for the agent. Done comments move to the bottom.
 * "Work through them" hands the open ones to the agent, which reads them over MCP and marks each one done.
 */
export function CommentsTab({ sessionId, onShowAgent }: { sessionId: string, onShowAgent: () => void }) {
  const editor = useEditorRef();
  const { comments, draftBlockId, cancelDraft, change } = useCommentsStore();
  const open = openComments(comments);
  const done = comments.filter((c) => c.done);
  const agentRunning = useLocalAgentStore((state) => state.running);

  // The page tints blocks that have an open comment.
  useEffect(() => { editor.api.redecorate(); }, [editor, comments]);

  const reveal = (comment: BlockComment) => {
    const block = blockById(editor, comment.blockId);
    if (!block) return;
    editor.tf.select(editor.api.start(block.path)!);
    editor.api.toDOMNode(block.node)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const workThrough = () => {
    onShowAgent();
    void useLocalAgentStore.getState().send({ sessionId, prompt: WORK_THROUGH });
  };

  return (
    <div className="flex flex-col gap-2 px-3 pt-1 text-ui">
      {draftBlockId && <Composer blockId={draftBlockId} onCancel={cancelDraft} onSave={(body) => void change({ op: 'add', blockId: draftBlockId, body })} />}
      {open.length === 0 && !draftBlockId && (
        <p className="py-6 text-center text-muted-foreground">
          No comments. Select some text and choose Comment to leave a note on its block, for you or for the agent.
        </p>
      )}
      {open.map((comment) => <Row key={comment.id} comment={comment} onOpen={() => reveal(comment)} />)}
      {open.length > 0 && (
        <button type="button" disabled={agentRunning} onClick={workThrough} className="mt-1 flex h-8 items-center justify-center gap-1.5 rounded-full bg-brand px-3 text-ui font-medium text-brand-foreground transition-transform active:scale-95 disabled:opacity-50">
          <SparkleIcon className="size-4" />
          Ask the agent to work through {open.length === 1 ? 'it' : `these ${open.length}`}
        </button>
      )}
      {done.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-default select-none text-xs text-muted-foreground">Done ({done.length})</summary>
          <div className="mt-1 flex flex-col gap-2">{done.map((comment) => <Row key={comment.id} comment={comment} onOpen={() => reveal(comment)} />)}</div>
        </details>
      )}
    </div>
  );
}

function Row({ comment, onOpen }: { comment: BlockComment, onOpen: () => void }) {
  const editor = useEditorRef();
  const change = useCommentsStore((state) => state.change);
  const excerpt = blockExcerpt(editor, comment.blockId);
  return (
    <div className={cn('rounded-lg bg-fill-hover px-2.5 py-2', comment.done && 'opacity-60')}>
      <button type="button" onClick={onOpen} className="block w-full cursor-default text-left">
        <span className="block truncate text-xs text-muted-foreground">{excerpt ?? 'The block was removed'}</span>
        <span className="mt-0.5 block whitespace-pre-wrap break-words">{comment.body}</span>
      </button>
      <div className="mt-1.5 flex gap-0.5">
        {comment.done
          ? <button type="button" className={quiet} onClick={() => void change({ op: 'reopen', commentId: comment.id })}><ArrowCounterClockwiseIcon className="size-3.5" />Reopen</button>
          : <button type="button" className={quiet} onClick={() => void change({ op: 'done', commentId: comment.id })}><CheckIcon className="size-3.5" />Done</button>}
        <button type="button" className={quiet} onClick={() => void change({ op: 'delete', commentId: comment.id })}><TrashIcon className="size-3.5" />Delete</button>
      </div>
    </div>
  );
}

function Composer({ blockId, onSave, onCancel }: { blockId: string, onSave: (body: string) => void, onCancel: () => void }) {
  const editor = useEditorRef();
  const [body, setBody] = useState('');
  const excerpt = blockExcerpt(editor, blockId);
  const save = () => { if (body.trim()) onSave(body.trim()); };
  return (
    <div className="rounded-lg bg-fill-hover px-2.5 py-2">
      <span className="block truncate text-xs text-muted-foreground">{excerpt}</span>
      <textarea
        autoFocus
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); save(); }
          if (event.key === 'Escape') onCancel();
        }}
        placeholder="What should change here?"
        rows={3}
        className="mt-1 w-full resize-none bg-transparent text-ui outline-none placeholder:text-ink-faint"
      />
      <div className="flex justify-end gap-0.5">
        <button type="button" className={quiet} onClick={onCancel}>Cancel</button>
        <button type="button" disabled={!body.trim()} className={cn(quiet, 'text-foreground disabled:opacity-40')} onClick={save}>Comment</button>
      </div>
    </div>
  );
}
