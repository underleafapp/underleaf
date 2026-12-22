import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useEditorRef } from 'platejs/react';
import { toast } from 'sonner';

import { readEditorSelection } from '@/editor/read-selection';
import { AgentSessionContext, AskAgentContext } from '@/features/local-agent/ask-agent-context';
import { runQuickEdit, type QuickEdit } from './quick-edit';

/** Sends what is asked in a box to the assistant. `onDone` puts the box away. */
export function useAskChipi(onDone: () => void) {
  const editor = useEditorRef();
  const askAgent = useContext(AskAgentContext);
  const sessionId = useContext(AgentSessionContext);
  const [working, setWorking] = useState<string>();
  const run = useRef<AbortController | undefined>(undefined);
  const stop = useCallback(() => {
    run.current?.abort();
    run.current = undefined;
    setWorking(undefined);
  }, []);
  useEffect(() => () => run.current?.abort(), []);

  const send = (prompt: string) => {
    const selection = readEditorSelection(editor);
    onDone();
    askAgent?.(prompt, { silent: true, ...(selection ? { selection } : {}) });
  };
  const quickEdit = async (edit: QuickEdit) => {
    if (!sessionId) return;
    const controller = new AbortController();
    run.current = controller;
    setWorking(`${edit.label}…`);
    try {
      await runQuickEdit(editor, sessionId, edit, controller.signal);
      if (run.current === controller) onDone();
    } catch (error) {
      if (!controller.signal.aborted) toast.error(error instanceof Error ? error.message : 'The edit did not work. Try again.');
    } finally {
      if (run.current === controller) { run.current = undefined; setWorking(undefined); }
    }
  };
  return { working, send, quickEdit, stop };
}

const HELD = 'underleaf-held-selection';

/** Keeps the selected words lit while a box beside them has the keyboard. */
export function holdSelection(range: Range): () => void {
  if (typeof Highlight === 'undefined') return () => undefined;
  const highlight = new Highlight(range);
  CSS.highlights.set(HELD, highlight);
  return () => { if (CSS.highlights.get(HELD) === highlight) CSS.highlights.delete(HELD); };
}

/** The page's own selection, when it holds some text. */
export function selectedRange(): Range | undefined {
  const selection = window.getSelection();
  return selection && selection.rangeCount > 0 && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : undefined;
}
