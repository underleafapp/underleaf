'use client';

import * as React from 'react';

import type { VariantProps } from 'class-variance-authority';
import TextareaAutosize, { type TextareaAutosizeProps } from 'react-textarea-autosize';

import { BaseCaptionPlugin } from '@platejs/caption';
import {
  CaptionPlugin,
  useCaptionButton,
  useCaptionButtonState,
} from '@platejs/caption/react';
import { createPrimitiveComponent } from '@udecode/cn';
import { cva } from 'class-variance-authority';
import { PathApi, isHotkey } from 'platejs';
import { useEditorRef, useElement, usePluginOption, useReadOnly } from 'platejs/react';

import { Button } from '@/components/ui/plate/button';
import { mediaCaptionText } from '@/components/ui/media-caption-text';
import { cn } from '@/lib/utils';

function isPath(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((part: unknown) => typeof part === 'number' && Number.isInteger(part) && part >= 0);
}

const captionVariants = cva('max-w-full', {
  defaultVariants: {
    align: 'center',
  },
  variants: {
    align: {
      center: 'mx-auto',
      left: 'mr-auto',
      right: 'ml-auto',
    },
  },
});

export interface CaptionProps
  extends Omit<React.ComponentProps<'figcaption'>, 'align'>,
    VariantProps<typeof captionVariants> {
  readOnly?: boolean;
}

export function Caption({
  align,
  className,
  hidden: hiddenProp,
  children,
  readOnly: _readOnlyProp,
  ...props
}: CaptionProps) {
  const element = useElement();
  const elementId = typeof element.id === 'string' ? element.id : String(element.id ?? '');
  const isVisible = usePluginOption(CaptionPlugin, 'isVisible', elementId);
  const captionText = mediaCaptionText(element.caption);
  const isHidden =
    hiddenProp !== undefined
      ? hiddenProp
      : !isVisible && captionText.length === 0;

  return (
    <figcaption
      {...props}
      hidden={isHidden}
      className={cn(
        captionVariants({ align }),
        isHidden && 'hidden',
        className
      )}
    >
      {children}
    </figcaption>
  );
}

export interface CaptionTextareaProps
  extends Omit<TextareaAutosizeProps, 'value' | 'defaultValue'> {
  readOnly?: boolean;
}

export function CaptionTextarea({
  className,
  readOnly: readOnlyProp,
  placeholder = 'Write a caption...',
  onFocus,
  onBlur,
  onChange,
  onCompositionStart,
  onCompositionEnd,
  onKeyDown,
  ...props
}: CaptionTextareaProps) {
  const element = useElement();
  const editor = useEditorRef();
  const isReadOnlyContext = useReadOnly();
  const readOnly = readOnlyProp ?? isReadOnlyContext;

  const [isComposing, setIsComposing] = React.useState(false);
  const [captionValue, setCaptionValue] = React.useState(() =>
    mediaCaptionText(element.caption)
  );
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  // Sync external changes (e.g. undo, redo, agent updates)
  const externalText = mediaCaptionText(element.caption);
  React.useEffect(() => {
    if (!isComposing) {
      setCaptionValue(externalText);
    }
  }, [externalText, isComposing]);

  // Focus textarea when focusEndPath matches this element
  const focusCaptionPath = usePluginOption(CaptionPlugin, 'focusEndPath');
  React.useEffect(() => {
    if (isPath(focusCaptionPath) && textareaRef.current) {
      const path = editor.api.findPath(element);
      if (path && PathApi.equals(path, focusCaptionPath)) {
        textareaRef.current.focus();
        editor.setOption(CaptionPlugin, 'focusEndPath', null);
      }
    }
  }, [editor, element, focusCaptionPath]);

  const updateEditorCaption = React.useCallback(
    (text: string) => {
      editor.tf.setNodes({ caption: [{ text }] }, { at: element });
    },
    [editor, element]
  );

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value;
    setCaptionValue(next);
    if (!isComposing) {
      updateEditorCaption(next);
    }
    onChange?.(e);
  };

  const handleCompositionStart = (
    e: React.CompositionEvent<HTMLTextAreaElement>
  ) => {
    setIsComposing(true);
    onCompositionStart?.(e);
  };

  const handleCompositionEnd = (
    e: React.CompositionEvent<HTMLTextAreaElement>
  ) => {
    setIsComposing(false);
    const next = e.currentTarget.value;
    setCaptionValue(next);
    updateEditorCaption(next);
    onCompositionEnd?.(e);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isHotkey('up', e)) {
      const path = editor.api.findPath(element);
      if (path) {
        e.preventDefault();
        editor.tf.focus({ at: path });
        return;
      }
    }
    if (isHotkey('down', e)) {
      const path = editor.api.findPath(element);
      if (path) {
        const nextNodePath = editor.api.after(path);
        if (nextNodePath) {
          e.preventDefault();
          editor.tf.focus({ at: nextNodePath });
          return;
        }
      }
    }
    onKeyDown?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLTextAreaElement>) => {
    if (e.target.value.length === 0) {
      editor.setOption(BaseCaptionPlugin, 'visibleId', null);
    }
    onBlur?.(e);
  };

  return (
    <TextareaAutosize
      ref={textareaRef}
      readOnly={readOnly}
      value={captionValue}
      placeholder={placeholder}
      onChange={handleChange}
      onCompositionStart={handleCompositionStart}
      onCompositionEnd={handleCompositionEnd}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
      onFocus={onFocus}
      className={cn(
        'mt-2 w-full resize-none border-none bg-inherit p-0 font-[inherit] text-inherit',
        'focus:outline-none focus:[&::placeholder]:opacity-0',
        'text-center print:placeholder:text-transparent',
        className
      )}
      {...props}
    />
  );
}

export const CaptionButton = createPrimitiveComponent(Button)({
  propsHook: useCaptionButton,
  stateHook: useCaptionButtonState,
});
