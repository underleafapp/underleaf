import { useCallback, useContext, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { onOutsideChange } from '@/features/desktop-editor/apply-outside';
import { flushDesktopSave } from '@/features/desktop-editor/use-desktop-room';
import { AskAgentContext } from '@/features/local-agent/ask-agent-context';
import { chipiRequest } from '@/features/local-agent/comment-request';
import { useEditorRequests } from '@/features/local-agent/editor-requests';
import type { Group, GroupOriginals } from '@/features/review/review-items';
import { useReviewStore } from '@/features/review/review-store';
import { desktopApp } from '@/lib/desktop-app';
import type { Submit, Thread } from './comment-thread';

const POLL_MS = 2500;
/** An agent's write reaches the page a moment before the note of what it changed is on disk. */
const AFTER_WRITE_MS = 250;

/**
 * The private notes the engine keeps about a file: its comments, and what agents in other apps changed, which the
 * review bar takes from here. Read again when the file changes, and now and then for what does not touch the file.
 */
export function useReviewFile(path: string): { threads: Thread[]; error: string; submit: Submit } {
  const start = useEditorRequests(path);
  const canAsk = Boolean(useContext(AskAgentContext));
  const [threads, setThreads] = useState<Thread[]>([]);
  const [error, setError] = useState('');
  const [version, refresh] = useState(0);
  const review = desktopApp()?.editor?.review;

  useEffect(() => {
    if (!review) return;
    let stopped = false;
    let timer: number;
    let stamp: unknown;
    const load = async () => {
      window.clearTimeout(timer);
      try {
        if (!document.hidden) {
          const data = (await review(path, { action: 'comment_list', version: stamp })) as
            | { unchanged: true }
            | { version: unknown; threads: Thread[]; groups: Group[] };
          if (stopped) return;
          if (!('unchanged' in data)) {
            stamp = data.version;
            setThreads(data.threads);
            const originals = await readOriginals(path, data.groups, (request) => review(path, request));
            if (stopped) return;
            useReviewStore.setState({ groups: data.groups, originals });
          }
          setError('');
        }
      } catch (err) {
        if (!stopped) setError(String(err));
      }
      if (!stopped) timer = window.setTimeout(load, POLL_MS);
    };
    void load();
    const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(load, AFTER_WRITE_MS); };
    const stopListening = onOutsideChange(soon);
    return () => {
      stopped = true;
      stopListening();
      window.clearTimeout(timer);
    };
  }, [path, review, version]);

  const submit: Submit = useCallback(async (request, askAgent = false) => {
    if (!review) return false;
    try {
      await flushDesktopSave();
      const result = (await review(path, request)) as { kept?: number; threadId?: string };
      const threadId = result.threadId ?? request.threadId;
      const text = typeof request.text === 'string' ? request.text.trim() : '';
      const prompt = chipiRequest(text) ?? (askAgent ? text : undefined);
      if (start && canAsk && prompt && typeof threadId === 'string' && (request.action === 'comment_add' || request.action === 'comment_reply')) {
        void start({ prompt, attachments: [] }, threadId).catch((err) => toast.error(String(err)));
      }
      if (result.kept) toast.info('Kept what you changed after the agent did.');
      refresh((n) => n + 1);
      return true;
    } catch (err) {
      toast.error(String(err));
      return false;
    }
  }, [canAsk, path, review, start]);

  useEffect(() => {
    useReviewStore.setState({ submit });
  }, [submit]);

  return { threads, error, submit };
}

/** How each group's blocks were before it, asked for once per write of the group. */
const MAX_KNOWN = 200;
const known = new Map<string, GroupOriginals>();
async function readOriginals(path: string, groups: readonly Group[], ask: (request: Record<string, unknown>) => Promise<unknown>): Promise<Record<string, GroupOriginals>> {
  const out: Record<string, GroupOriginals> = {};
  for (const group of groups) {
    const key = `${path}\0${group.reviewId}:${group.commits ?? 0}`;
    let blocks = known.get(key);
    if (!blocks) {
      const answer = await ask({ action: 'review_originals', reviewId: group.reviewId }) as { blocks?: GroupOriginals } | null;
      blocks = answer?.blocks ?? {};
      if (known.size >= MAX_KNOWN) {
        const oldest = known.keys().next().value;
        if (oldest !== undefined) known.delete(oldest);
      }
      known.set(key, blocks);
    }
    out[group.reviewId] = blocks;
  }
  return out;
}
