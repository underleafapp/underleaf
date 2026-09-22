import type { PlateEditor } from 'platejs/react';
import { getApiCredentials, getApiUrl } from '@/lib/api-url';
import { useAuthStore } from '@/lib/auth-store';
import { ensureContentIds } from '@underleaf/document-core';

export type AiAction = 'rewrite' | 'grammar' | 'summarize' | 'formal' | 'custom';

export interface RunAiOptions {
  action: AiAction;
  customPrompt?: string;
  context?: 'text' | 'code' | 'math' | 'table' | 'mermaid';
}

export async function requestInlineAi(
  text: string,
  options: RunAiOptions
): Promise<string> {
  const userId = useAuthStore.getState().effectiveUserId;
  const res = await fetch(getApiUrl('/api/inline-ai'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-user-id': userId,
    },
    credentials: getApiCredentials(),
    body: JSON.stringify({
      text,
      action: options.action,
      prompt: options.customPrompt,
      context: options.context || 'text',
    }),
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `AI request failed (${res.status})`);
  }

  const data = (await res.json()) as { result?: string };
  return data.result || '';
}

/**
 * Plate-native AI transform: rewrites the selected text or block directly in
 * the Plate editor tree.
 */
export async function executeAiTransform(
  editor: PlateEditor,
  options: RunAiOptions
): Promise<void> {
  const targetSelection = editor.selection;
  if (!targetSelection) return;

  const selectedText = editor.api.string(targetSelection);
  if (!selectedText && options.action !== 'custom') return;

  const result = await requestInlineAi(selectedText, options);
  if (!result) return;

  const isSelectionValid = (sel: typeof editor.selection) => {
    if (!sel) return false;
    if (typeof editor.api?.hasPath !== 'function') return true;
    try {
      return editor.api.hasPath(sel.anchor.path) && editor.api.hasPath(sel.focus.path);
    } catch {
      return false;
    }
  };

  const at = isSelectionValid(targetSelection) ? targetSelection : editor.selection;
  if (!at) return;

  const hasMarkdownFormatting = /[*_`~[\]$#|>-]/.test(result) || result.includes('\n');
  if (hasMarkdownFormatting) {
    try {
      // Markdown codecs pull in the static Plate editor and syntax tooling.
      // They are needed only after the user invokes AI, so keep them out of
      // the editor's initial static dependency closure.
      const { PlateMarkdownCodec } = await import('@/editor/export/markdown');
      const nodes = PlateMarkdownCodec.deserialize(result);
      if (nodes && nodes.length > 0) {
        const withIds = ensureContentIds(nodes);
        editor.tf.withoutNormalizing(() => {
          editor.tf.select?.(at);
          editor.tf.deleteFragment();
          editor.tf.insertNodes(withIds, { at, select: true });
        });
        return;
      }
    } catch {
      // fallback to insertText
    }
  }

  editor.tf.withoutNormalizing(() => {
    editor.tf.select?.(at);
    editor.tf.deleteFragment();
    editor.tf.insertText(result, { at });
  });
}

/**
 * Plate-native AI transform: generates content and inserts a new block below.
 */
export async function executeAiGenerateBelow(
  editor: PlateEditor,
  prompt: string
): Promise<void> {
  const result = await requestInlineAi('', { action: 'custom', customPrompt: prompt });
  if (!result) return;

  try {
    const { PlateMarkdownCodec } = await import('@/editor/export/markdown');
    const nodes = PlateMarkdownCodec.deserialize(result);
    if (nodes && nodes.length > 0) {
      const withIds = ensureContentIds(nodes);
      editor.tf.withoutNormalizing(() => {
        editor.tf.insertNodes(withIds, { select: true });
      });
      return;
    }
  } catch {
    // fallback
  }

  editor.tf.withoutNormalizing(() => {
    editor.tf.insertNodes(
      editor.api.create.block({
        type: 'p',
        children: [{ text: result }],
      }),
      { select: true }
    );
  });
}
