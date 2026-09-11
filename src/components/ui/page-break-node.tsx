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
      className={cn('my-6 select-none', className)}
      editor={editor}
      element={element}
      attributes={{
        ...attributes,
        contentEditable: false,
        'data-plate-open-context-menu': true,
      }}
      {...props}
    >
      <div className="group relative flex items-center justify-center">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t-2 border-dashed border-muted-foreground/30 group-hover:border-primary/50 transition-colors" />
        </div>
        <div className="relative flex items-center gap-2 rounded-full border border-border/80 bg-background px-3 py-1 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase shadow-xs group-hover:text-foreground transition-colors">
          <span>Page Break</span>
          <button
            type="button"
            onClick={handleDelete}
            title="Remove page break"
            className="rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors cursor-pointer"
          >
            <DeleteIcon className="size-3" />
          </button>
        </div>
      </div>
      {children}
    </PlateElement>
  );
}
