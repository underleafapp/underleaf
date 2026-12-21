import type { PlateEditor } from 'platejs/react';
import { getApiCredentials, getApiUrl } from '@/lib/api-url';
import { requireApp } from '@/features/browser-editor/app-required';
import { desktopInlineAi } from '@/features/inline-ai/desktop-inline-ai';
import type { Value } from 'platejs';
import { captureEditorTarget } from '../selection-target';
import { collectNodeIds, freshenFragmentIds, isNodeRecord } from '../document/node-utils';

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
  const local = desktopInlineAi({ text, action: options.action, prompt: options.customPrompt, context: options.context || 'text' });
  if (local) return (await local).result;
  requireApp('ai_toolbar');
  const res = await fetch(getApiUrl('/api/inline-ai'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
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

  const data: unknown = await res.json();
  if (!isNodeRecord(data) || typeof data.result !== 'string') throw new Error('AI response contained an invalid result');
  return data.result;
}

/**
 * Plate-native AI transform: rewrites the selected text or block directly in
 * the Plate editor tree.
 */
export async function executeAiTransform(
  editor: PlateEditor,
  options: RunAiOptions,
  confirm?: (text: string) => Promise<boolean>
): Promise<void> {
  const target = captureEditorTarget(editor);
  try {
    const initial = target.resolve();
    if (!initial) return;
    const selectedText = editor.api.string(initial);
    if (!selectedText && options.action !== 'custom') return;
    const result = await requestInlineAi(selectedText, options);
    if (!result || (confirm && !(await confirm(result)))) return;

    const nodes = /[*_`~[\]$#|>-]|\n/.test(result) ? await parseAiContent(editor, result) : null;
    const at = target.resolve();
    // A late response must not overwrite text the user has since edited.
    if (!at || editor.api.string(at) !== selectedText) {
      if (confirm) throw new Error('The original passage changed. Select it again.')
      return
    }
    editor.tf.withoutNormalizing(() => {
      if (nodes) editor.tf.insertFragment(nodes, { at });
      else editor.tf.insertText(result, { at });
    });
  } finally {
    target.release();
  }
}

async function parseAiContent(editor: PlateEditor, result: string): Promise<Value | null> {
  try {
    const { parseMarkdown } = await import('@/lib/markdown-parse');
    const existingIds = Array.from(collectNodeIds(editor.children));
    const parsed = await parseMarkdown({ markdown: result, existingIds });
    const value = (parsed?.nodes ?? []) as Value;
    if (!value.length) return null;
    return freshenFragmentIds(value, new Set(existingIds));
  } catch {
    return null;
  }
}

/**
 * Plate-native AI transform: generates content and inserts a new block below.
 */
export async function executeAiGenerateBelow(
  editor: PlateEditor,
  prompt: string
): Promise<void> {
  const index = editor.selection ? (editor.api.edges(editor.selection)?.[1].path[0] ?? editor.children.length - 1) : editor.children.length - 1;
  const original = editor.children[index];
  const ref = original ? editor.api.pathRef([index]) : null;
  try {
    const result = await requestInlineAi('', { action: 'custom', customPrompt: prompt });
    if (!result) return;
    const nodes = await parseAiContent(editor, result);
    const path = ref?.current;
    if (editor.api.isReadOnly() || (original && (!path || editor.children[path[0]]?.id !== original.id))) return;
    editor.tf.withoutNormalizing(() => {
      editor.tf.insertNodes(nodes ?? [editor.api.create.block({ type: 'p', children: [{ text: result }] })], {
        at: [path ? path[0] + 1 : editor.children.length],
        select: true,
      });
    });
  } finally {
    ref?.unref();
  }
}
