'use client';

import * as React from 'react';

import type { TElement } from 'platejs';

import { FontSizePlugin } from '@platejs/basic-styles/react';
import { KEYS } from 'platejs';
import { useEditorPlugin, useEditorSelector } from 'platejs/react';

import {
  Popover,
  PopoverContent,
  PopoverAnchor,
} from '@/components/ui/plate/popover';
import { cn } from '@/lib/utils';

import { ToolbarButton } from './toolbar';
import { DecreaseIcon, IncreaseIcon } from './semantic-icons';
import { fontSizePixels, parseFontSizeInput } from './font-size-value';

const DEFAULT_FONT_SIZE = '16';

const FONT_SIZE_MAP = {
  h1: '36',
  h2: '24',
  h3: '20',
  h4: '18',
  h5: '16',
  h6: '14',
} as const;

const FONT_SIZES = [
  '8',
  '9',
  '10',
  '12',
  '14',
  '16',
  '18',
  '24',
  '30',
  '36',
  '48',
  '60',
  '72',
  '96',
] as const;

export function FontSizeToolbarButton() {
  const [inputValue, setInputValue] = React.useState(DEFAULT_FONT_SIZE);
  const [isFocused, setIsFocused] = React.useState(false);
  const { editor, tf } = useEditorPlugin(FontSizePlugin);

  const cursorFontSize = useEditorSelector((editor) => {
    const fontSize = editor.api.marks()?.[KEYS.fontSize];

    if (fontSize) {
      return String(fontSizePixels(fontSize) ?? 16);
    }

    const [block] = editor.api.block<TElement>() || [];

    if (!block?.type) return DEFAULT_FONT_SIZE;
    const blockSize = fontSizePixels(block.fontSize);
    if (blockSize) return String(blockSize);

    return block.type in FONT_SIZE_MAP
      ? FONT_SIZE_MAP[block.type as keyof typeof FONT_SIZE_MAP]
      : DEFAULT_FONT_SIZE;
  }, []);

  const handleInputChange = () => {
    const newSize = parseFontSizeInput(inputValue);
    if (newSize === undefined) {
      setInputValue(cursorFontSize);
      editor.tf.focus();
      return;
    }
    if (newSize !== Number(cursorFontSize)) {
      tf.fontSize.addMark(`${newSize}px`);
    }

    editor.tf.focus();
  };

  const handleFontSizeChange = (delta: number) => {
    const newSize = Math.min(100, Math.max(1, Number(cursorFontSize) + delta));
    tf.fontSize.addMark(`${newSize}px`);
    editor.tf.focus();
  };

  const displayValue = isFocused ? inputValue : cursorFontSize;

  return (
    <div className="flex h-7 items-center gap-1 rounded-md bg-muted/60 p-0">
      <ToolbarButton onClick={() => handleFontSizeChange(-1)} tooltip="Decrease font size">
        <DecreaseIcon />
      </ToolbarButton>

      <Popover open={isFocused} modal={false}>
        <PopoverAnchor asChild>
          <input
            className={cn(
              'h-full w-10 shrink-0 bg-transparent px-1 text-center text-sm hover:bg-muted'
            )}
            value={displayValue}
            aria-label="Font size in pixels"
            inputMode="decimal"
            onBlur={() => {
              setIsFocused(false);
              handleInputChange();
            }}
            onChange={(e) => setInputValue(e.target.value)}
            onFocus={() => {
              setIsFocused(true);
              setInputValue(cursorFontSize);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleInputChange();
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setInputValue(cursorFontSize);
                setIsFocused(false);
              }
            }}
            data-plate-focus="true"
            type="text"
          />
        </PopoverAnchor>
        <PopoverContent
          className="w-10 px-px py-1"
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {FONT_SIZES.map((size) => (
            <button
              key={size}
              className={cn(
                'flex h-8 w-full items-center justify-center text-sm hover:bg-accent data-[highlighted=true]:bg-accent'
              )}
              onClick={() => {
                tf.fontSize.addMark(`${size}px`);
                setIsFocused(false);
                editor.tf.focus();
              }}
              onMouseDown={(event) => event.preventDefault()}
              data-highlighted={size === displayValue}
              type="button"
            >
              {size}
            </button>
          ))}
        </PopoverContent>
      </Popover>

      <ToolbarButton onClick={() => handleFontSizeChange(1)} tooltip="Increase font size">
        <IncreaseIcon />
      </ToolbarButton>
    </div>
  );
}
