'use client';

import * as React from 'react';

import { CalloutPlugin } from '@platejs/callout/react';
import { PlateElement, useEditorRef } from 'platejs/react';

import { Button } from '@/components/ui/plate/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/plate/dropdown-menu';
import { CALLOUT_ICON_OPTIONS, resolveCalloutIcon, resolveCalloutId } from '@/lib/callout-icons';
import {
  CALLOUT_VARIANTS,
  normalizeCalloutVariant,
} from '@/lib/callout-colors';
import { cn } from '@/lib/utils';

import { createCalloutKit } from './callout-feature';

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

  const selectIcon = (iconId: string) => {
    const currentPath = editorRef.api.findPath(element);
    if (currentPath) {
      editorRef.tf.setNodes({ icon: iconId }, { at: currentPath });
    }
    setOpen(false);
  };

  const IconComponent = resolveCalloutIcon(element.icon);
  const activeIconId = resolveCalloutId(element.icon);
  const activeVariant = normalizeCalloutVariant(element.variant);
  const activePalette = CALLOUT_VARIANTS[activeVariant];
  const customBackground = typeof element.backgroundColor === 'string' && element.backgroundColor.trim()
    ? element.backgroundColor
    : undefined;

  return (
    <PlateElement
      className={cn('my-1.5 flex rounded-md px-3 py-2.5 text-foreground', className)}
      editor={editor}
      element={element}
      style={{
        // A tint of the accent reads in both themes; the PDF keeps the light fill.
        backgroundColor: customBackground ?? `color-mix(in srgb, ${activePalette.accent} 10%, transparent)`,
      }}
      attributes={{
        ...attributes,
        'data-plate-open-context-menu': true,
      }}
      {...props}
    >
      <div className="flex w-full gap-2.5 items-start">
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              className="size-6 select-none p-0 rounded flex items-center justify-center shrink-0 transition-colors hover:bg-muted-foreground/15"
              style={{ color: activePalette.accent }}
              aria-label="Change callout icon"
              contentEditable={false}
            >
              <IconComponent className="size-4.5" weight="duotone" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            side="bottom"
            className="grid w-44 grid-cols-4 gap-1 p-1.5"
          >
            {CALLOUT_ICON_OPTIONS.map((item) => {
              const ItemIcon = item.icon;
              const isSelected = activeIconId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  className={cn(
                    'flex size-9 items-center justify-center rounded-md p-1.5 transition-colors hover:bg-muted text-muted-foreground hover:text-foreground',
                    isSelected && 'bg-accent text-accent-foreground ring-1 ring-border font-medium'
                  )}
                  onClick={() => selectIcon(item.id)}
                >
                  <ItemIcon className="size-4.5" weight={isSelected ? 'bold' : 'duotone'} />
                </button>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="w-full">{children}</div>
      </div>
    </PlateElement>
  );
}

/** Interactive Plate plugin factory for the callout feature. */
export const createInteractiveCalloutKit = () =>
  createCalloutKit(CalloutPlugin, CalloutElement);
