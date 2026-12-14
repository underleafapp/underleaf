'use client';

import * as React from 'react';
import { PlateElement, useEditorRef, useSelected } from 'platejs/react';
import type { Path } from 'platejs';
import { cn } from '@/lib/utils';
import { DeleteIcon } from './semantic-icons';

/**
 * A page break is the end of the page: the page view stretches it to the
 * bottom margin (features/page-view) and what follows opens a new sheet. It
 * has no height of its own, as in print, and is not a block to select or
 * drag (see PageBreakPlugin). The marker shows where the break sits when the
 * pointer is over the blank paper, with a button to remove it; Backspace at
 * the top of the next page does the same.
 */
export function PageBreakElement({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();
  const selected = useSelected();

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    // Looked up on click: blocks added above since the last render move this one.
    const path = editorRef.api.findPath(element) as Path | undefined;
    if (path) {
      editorRef.tf.removeNodes({ at: path });
    }
  };

  return (
    <PlateElement
      className={cn('group/pagebreak relative select-none', className)}
      editor={editor}
      element={element}
      attributes={{
        ...attributes,
        contentEditable: false,
        'data-plate-open-context-menu': true,
      }}
      {...props}
    >
      <span className="sr-only">Page break</span>
      {/* Editor chrome: the PDF shows nothing where a page breaks. */}
      <div
        aria-hidden="true"
        data-underleaf-ui=""
        className={cn(
          'absolute inset-x-0 top-0 flex h-5 items-center gap-2 opacity-25 transition-opacity duration-150 group-hover/pagebreak:opacity-100 motion-reduce:transition-none',
          selected && 'opacity-100',
        )}
      >
        <div className="h-px flex-1 border-t border-dashed border-(--ul-faint,var(--border))" />
        <span className="font-sans text-2xs font-medium text-(--ul-faint,var(--muted-foreground))">Page break</span>
        <button
          type="button"
          onClick={handleDelete}
          title="Remove page break"
          aria-label="Remove page break"
          className="pointer-events-none flex size-5 cursor-pointer items-center justify-center rounded-full text-(--ul-faint,var(--muted-foreground)) opacity-0 transition-opacity hover:text-destructive focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover/pagebreak:pointer-events-auto group-hover/pagebreak:opacity-100"
        >
          <DeleteIcon className="size-3" />
        </button>
        <div className="h-px flex-1 border-t border-dashed border-(--ul-faint,var(--border))" />
      </div>
      {children}
    </PlateElement>
  );
}
