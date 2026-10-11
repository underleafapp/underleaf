'use client';

import * as React from 'react';
import { PlateElement, useEditorRef } from 'platejs/react';
import type { Path } from 'platejs';
import { cn } from '@/lib/utils';
import { DeleteIcon } from './semantic-icons';

export function PageBreakElement({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();
  const path = editor?.api.findPath(element) as Path | undefined;

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (path) {
      editorRef.tf.removeNodes({ at: path });
    }
  };

  return (
    <PlateElement
      className={cn('my-4 select-none', className)}
      editor={editor}
      element={element}
      attributes={{
        ...attributes,
        contentEditable: false,
        'data-plate-open-context-menu': true,
      }}
      {...props}
    >
      <div className="group relative">
        <span className="sr-only">Page break</span>
        <div aria-hidden="true" className="relative h-10">
          <div className="absolute inset-x-0 top-0 h-1.5 border-b border-border/70 bg-background" />
          <div className="absolute inset-x-0 inset-y-1.5 border-y border-border/45 bg-muted/45" />
          <div className="absolute inset-x-0 bottom-0 h-1.5 border-t border-border/70 bg-background" />
        </div>
        <button
          type="button"
          onClick={handleDelete}
          title="Remove page break"
          aria-label="Remove page break"
          className="absolute left-1/2 top-1/2 flex size-6 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-border bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-destructive focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100 group-focus-within:opacity-100"
        >
          <DeleteIcon className="size-3" />
        </button>
      </div>
      {children}
    </PlateElement>
  );
}
