'use client';

import * as React from 'react';
import { PlateElement, useEditorRef, useReadOnly } from 'platejs/react';
import { INVOICE_LINES_NODE_DATA_SCHEMA } from '@underleaf/document-core/invoice-lines';
import { InvoiceLinesTable } from '@underleaf/document-export/invoice-lines-table';
import { BracesIcon } from '@/components/ui/icons';
import { Button } from '@/components/ui/plate/button';
import { cn } from '@/lib/utils';

const DATA_KEYS = ['title', 'currency', 'items', 'taxRate', 'taxLabel', 'discount'] as const;

function editableData(element: Record<string, unknown>): string {
  const data = Object.fromEntries(DATA_KEYS.flatMap((key) => element[key] === undefined ? [] : [[key, element[key]]]));
  return JSON.stringify(data, null, 2);
}

/**
 * The editor exposes the same data contract agents use: edits are applied
 * only when they validate, so the preview can never show an invalid block.
 */
export function InvoiceLinesElement({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();
  const readOnly = useReadOnly();
  const [draft, setDraft] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const apply = () => {
    if (draft === null) return;
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(draft);
    } catch {
      setError('Data must be valid JSON.');
      return;
    }
    const result = INVOICE_LINES_NODE_DATA_SCHEMA.safeParse({ ...(parsedJson as object), type: 'invoice_lines' });
    if (!result.success) {
      const issue = result.error.issues[0];
      setError(`${issue.path.length ? `${issue.path.join('.')}: ` : ''}${issue.message}`);
      return;
    }
    const path = editorRef.api.findPath(element);
    if (!path) return;
    const next = Object.fromEntries(DATA_KEYS.map((key) => [key, (result.data as Record<string, unknown>)[key]]));
    editorRef.tf.setNodes(next, { at: path });
    setDraft(null);
    setError(null);
  };

  return (
    <PlateElement
      className={cn('my-4 select-none', className)}
      editor={editor}
      element={element}
      attributes={{ ...attributes, contentEditable: false, 'data-plate-open-context-menu': true }}
      {...props}
    >
      <div className="group relative rounded-xl border border-border/80 bg-card p-4 text-sm shadow-xs" contentEditable={false}>
        {!readOnly && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={draft === null ? 'Edit invoice data' : 'Close invoice data'}
            aria-pressed={draft !== null}
            title={draft === null ? 'Edit invoice data' : 'Close invoice data'}
            data-underleaf-ui
            data-plate-prevent-deselect
            data-plate-prevent-unselect
            onClick={() => { setDraft(draft === null ? editableData(element) : null); setError(null); }}
            className="absolute right-2 top-2 z-10 size-7 rounded-md bg-background/85 text-muted-foreground opacity-0 backdrop-blur-sm group-hover:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100"
          >
            <BracesIcon className="size-4" />
          </Button>
        )}
        {draft !== null && !readOnly && (
          <div className="mb-3 space-y-2">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-label="Invoice data (JSON)"
              spellCheck={false}
              className="h-56 w-full resize-y rounded-md border border-border bg-background p-2 font-mono text-xs outline-none focus:ring-1 focus:ring-ring"
            />
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => { setDraft(null); setError(null); }}>Cancel</Button>
              <Button type="button" size="sm" onClick={apply}>Apply</Button>
            </div>
          </div>
        )}
        <InvoiceLinesTable element={element as Record<string, unknown>} />
      </div>
      {children}
    </PlateElement>
  );
}
