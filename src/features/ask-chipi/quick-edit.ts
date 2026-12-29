import type { PlateEditor } from 'platejs/react';

import { executeAiTransform, type AiAction } from '@/editor/ai/transforms';
import { isEnabled, useEnabledAgents } from '@/features/local-agent/enabled-agents';
import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { diffBlocks, textPatch, type BlockNode } from '@/features/local-agent/turn-changes';

export interface QuickEdit { label: string; action: AiAction }

/** The edits one press away on a selection; the rest are under More. */
export const QUICK_EDITS: readonly QuickEdit[] = [
  { label: 'Improve', action: 'rewrite' },
  { label: 'Fix grammar', action: 'grammar' },
  { label: 'Shorten', action: 'custom' },
];
export const MORE_QUICK_EDITS: readonly QuickEdit[] = [
  { label: 'Expand', action: 'custom' },
  { label: 'Make more formal', action: 'formal' },
  { label: 'Summarize', action: 'summarize' },
  { label: 'Translate to English', action: 'custom' },
];

/**
 * Rewrites the selected text with one quick answer from the assistant. The result goes on the page as a change to
 * keep or undo, and the request shows in the conversation like any other.
 */
export async function runQuickEdit(editor: PlateEditor, sessionId: string, edit: QuickEdit, signal: AbortSignal): Promise<void> {
  const store = useLocalAgentStore.getState();
  const preferredAgent = isEnabled(useEnabledAgents.getState().off, store.agent) ? store.agent : undefined;
  const selection = editor.selection ? editor.api.string(editor.selection) : '';
  // The edit holds its own place in the text from here on, whatever happens to the selection meanwhile.
  let before: BlockNode[] | undefined;
  const run = executeAiTransform(editor, {
    action: edit.action,
    ...(edit.action === 'custom' ? { customPrompt: edit.label } : {}),
    ...(preferredAgent ? { agent: preferredAgent } : {}),
    signal,
  }, () => {
    before = editor.children as BlockNode[];
    return Promise.resolve(!signal.aborted);
  });
  const turn = await store.addQuickEdit(sessionId, edit.label, selection);
  const finish = (result: Parameters<typeof store.finishQuickEdit>[1]) => { if (turn) store.finishQuickEdit(turn, result); };
  try {
    await Promise.race([run, new Promise<void>((resolve) => { signal.addEventListener('abort', () => resolve(), { once: true }); })]);
    if (signal.aborted) {
      run.catch(() => undefined);
      finish({ cancelled: true });
      return;
    }
    const changes = before ? diffBlocks(before, editor.children as BlockNode[]) : [];
    finish({ changes: changes.map((change) => change.before && change.after
      ? { ...change, patches: [textPatch(JSON.stringify(change.before), JSON.stringify(change.after))] }
      : change) });
  } catch (error) {
    finish({ error: error instanceof Error ? error.message : 'The edit did not work. Try again.' });
    throw error;
  }
}
