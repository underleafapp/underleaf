'use client';

import * as React from 'react';

import { PlateElement, useEditorRef } from 'platejs/react';
import type { Path } from 'platejs';

import { Button } from '@/components/ui/plate/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/plate/dropdown-menu';
import { cn } from '@/lib/utils';

const CALLOUT_ICONS = ['💡', '📌', '⚠️', '✅', '🔥', '❓', '📝', '🎯'];

export function CalloutElement({
  attributes,
  children,
  className,
  editor,
  element,
  ...props
}: React.ComponentProps<typeof PlateElement>) {
  const editorRef = useEditorRef();
  const [open, setOpen] = React.useState(false);
  const path = editor?.api.findPath(element) as Path | undefined;

  const selectIcon = (icon: string) => {
    if (path) {
      editorRef.tf.setNodes({ icon }, { at: path });
    }
    setOpen(false);
  };

  return (
    <PlateElement
      className={cn('my-1 flex rounded-sm bg-muted p-4 pl-3', className)}
      editor={editor}
      element={element}
      style={{
        backgroundColor: element.backgroundColor as any,
      }}
      attributes={{
        ...attributes,
        'data-plate-open-context-menu': true,
      }}
      {...props}
    >
      <div className="flex w-full gap-2 rounded-md">
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              className="size-6 select-none p-1 text-[18px] hover:bg-muted-foreground/15"
              style={{
                fontFamily:
                  '"Apple Color Emoji", "Segoe UI Emoji", NotoColorEmoji, "Noto Color Emoji", "Segoe UI Symbol", "Android Emoji", EmojiSymbols',
              }}
              contentEditable={false}
            >
              {(element.icon as any) || '💡'}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            side="bottom"
            className="grid w-40 grid-cols-4 gap-1 p-1"
          >
            {CALLOUT_ICONS.map((icon) => (
              <button
                key={icon}
                type="button"
                className="rounded p-1 text-lg hover:bg-muted"
                onClick={() => selectIcon(icon)}
              >
                {icon}
              </button>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="w-full">{children}</div>
      </div>
    </PlateElement>
  );
}
