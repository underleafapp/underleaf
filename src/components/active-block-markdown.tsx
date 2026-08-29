'use client';

import * as React from 'react';
import type { TElement, Value } from 'platejs';
import type { PlateEditor } from 'platejs/react';
import { CheckIcon, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { plateToMarkdown, markdownToPlateValue } from '@/editor/export/markdown';
import { cn } from '@/lib/utils';

export interface ActiveBlockMarkdownProps {
  editor: PlateEditor;
  blockId: string;
  onClose: () => void;
  className?: string;
}

/**
 * Inline active-block Markdown editor.
 * Renders an in-place auto-sizing Markdown editor for the focused block.
 * Preserves the stable block ID, sibling blocks, and creates a clean single-step undo transaction.
 */
export function ActiveBlockMarkdown({
  editor,
  blockId,
  onClose,
  className,
}: ActiveBlockMarkdownProps) {
  const original = React.useMemo(() => {
    const index = editor.children.findIndex(
      (node) => (node as { id?: unknown }).id === blockId
    );
    return index >= 0 ? { index, node: editor.children[index] as TElement } : null;
  }, [blockId, editor]);

  const [source, setSource] = React.useState(() => {
    if (!original) return '';
    return plateToMarkdown([original.node] as Value);
  });
  const [error, setError] = React.useState<string | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  React.useEffect(() => {
    textareaRef.current?.focus();
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.max(80, textareaRef.current.scrollHeight)}px`;
    }
  }, []);

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setSource(e.target.value);
    setError(null);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.max(80, e.target.scrollHeight)}px`;
  };

  const apply = React.useCallback(() => {
    if (!original) return;
    try {
      const parsed = markdownToPlateValue(source);
      if (parsed.length === 0) {
        throw new Error('Markdown cannot be empty.');
      }
      const replacements = parsed.map((node, i) => ({
        ...node,
        id: i === 0 && blockId ? blockId : ((node as any).id || crypto.randomUUID()),
      }));

      editor.tf.withoutNormalizing(() => {
        editor.tf.removeNodes({ at: [original.index] });
        editor.tf.insertNodes(replacements, { at: [original.index], select: true });
      });

      onClose();
      editor.tf.focus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not parse Markdown.');
    }
  }, [blockId, editor, onClose, original, source]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      editor.tf.focus();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      apply();
    }
  };

  if (!original) return null;

  return (
    <div
      className={cn(
        'relative my-2 rounded-lg border border-brand/40 bg-card p-3 shadow-sm',
        className
      )}
    >
      <div className="flex items-center justify-between pb-2 border-b border-border/60 text-xs text-muted-foreground">
        <span className="font-mono font-medium text-foreground">Markdown Source</span>
        <div className="flex items-center gap-1">
          <span className="text-[11px] text-muted-foreground mr-2">
            <kbd className="font-sans px-1 py-0.5 rounded bg-muted">⌘+Enter</kbd> to save, <kbd className="font-sans px-1 py-0.5 rounded bg-muted">Esc</kbd> to cancel
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={onClose}
            aria-label="Cancel source editing"
            className="size-6 text-muted-foreground hover:text-foreground"
          >
            <XIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="default"
            size="xs"
            onClick={apply}
            className="h-6 gap-1 px-2 text-xs"
          >
            <CheckIcon className="size-3" />
            Apply
          </Button>
        </div>
      </div>
      <textarea
        ref={textareaRef}
        value={source}
        onChange={handleInput}
        onKeyDown={handleKeyDown}
        className="mt-2 w-full resize-none border-0 bg-transparent p-0 font-mono text-xs leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/40"
        placeholder="Type Markdown here…"
        spellCheck={false}
        aria-label="Active block markdown input"
      />
      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
