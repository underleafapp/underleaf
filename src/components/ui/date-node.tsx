'use client';
import { lazy, Suspense, useState } from 'react';

import {
  formatDateValue,
  getDateDisplayLabel,
  parseCanonicalDateValue,
} from '@platejs/date';
import type { TDateElement } from 'platejs';
import type { PlateElementProps } from 'platejs/react';

import { PlateElement, useReadOnly } from 'platejs/react';

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/plate/popover';
import { cn } from '@/lib/utils';
import { inlineSuggestionVariants } from '@/lib/plate/suggestion';

const Calendar = lazy(() => import('./plate/calendar').then(module => ({ default: module.Calendar })));

export function DateElement(props: PlateElementProps<TDateElement>) {
  const { editor, element } = props;
  const readOnly = useReadOnly();
  const [open, setOpen] = useState(false);

  const trigger = (
    <span
      className={cn(
        // Plain text in the line, as print sets a date; only a hover tint shows it opens a picker.
        'w-fit cursor-pointer rounded-xs transition-colors hover:bg-(--ul-fill)',
        inlineSuggestionVariants()
      )}
      contentEditable={false}
      draggable
    >
      {element.date || element.rawDate ? (
        getDateDisplayLabel(element)
      ) : (
        <span>Pick a date</span>
      )}
    </span>
  );

  return (
    <PlateElement
      {...props}
      as="span"
      className="inline-block"
      attributes={{
        ...props.attributes,
        contentEditable: false,
      }}
    >
      {readOnly ? (
        trigger
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          <PopoverContent className="w-auto p-0">
            {open && (
              <Suspense fallback={<div className="p-4 text-sm text-muted-foreground">Loading calendar…</div>}>
                <Calendar
                  selected={parseCanonicalDateValue(element.date ?? '')}
                  // Open on the date's own month; the picker otherwise shows today's.
                  defaultMonth={parseCanonicalDateValue(element.date ?? '') ?? undefined}
                  onSelect={(date) => {
                    if (!date) return;
                    editor.tf.setNodes(
                      { date: formatDateValue(date), rawDate: undefined },
                      { at: element }
                    );
                    setOpen(false);
                  }}
                  mode="single"
                  initialFocus
                />
              </Suspense>
            )}
          </PopoverContent>
        </Popover>
      )}
      {props.children}
    </PlateElement>
  );
}
