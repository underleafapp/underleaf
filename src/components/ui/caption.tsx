import * as React from 'react';
import { flushSync } from 'react-dom';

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

import { Button } from '@/components/ui/button';
import { mediaCaptionText } from '@/lib/media-policy';
import { PRINT_MODE } from '@/lib/print-mode';
import { cn } from '@/lib/utils';
import { useCaptionLabel } from './caption-label';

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
    VariantProps<typeof captionVariants> {}

export function Caption({
  align,
  className,
  hidden: hiddenProp,
  children,
  ...props
}: CaptionProps) {
  const element = useElement();
  const elementId = String(element.id ?? '');
  const isVisible = usePluginOption(CaptionPlugin, 'isVisible', elementId);
  const captionText = mediaCaptionText(element.caption);
  // A referenced figure prints "Figure 1" even with no caption text, so its caption shows here too.
  const label = useCaptionLabel();
  const isHidden =
    hiddenProp !== undefined
      ? hiddenProp
      : !isVisible && captionText.length === 0 && label === undefined;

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
  /** The number the PDF prints before the caption ("Figure 1"), shown in the same place. */
  label?: string;
  /** Figures center their captions; tables set theirs flush left, as print does. */
  align?: 'center' | 'left';
  /** For blocks that keep their caption as a plain string: the text, and how to store a change. */
  value?: string;
  onValueChange?: (text: string) => void;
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
  label,
  align = 'center',
  value,
  onValueChange,
  ...props
}: CaptionTextareaProps) {
  const element = useElement();
  const editor = useEditorRef();
  const isReadOnlyContext = useReadOnly();
  const readOnly = readOnlyProp ?? isReadOnlyContext;

  const [isComposing, setIsComposing] = React.useState(false);
  const externalText = value ?? mediaCaptionText(element.caption);
  const [captionValue, setCaptionValue] = React.useState(externalText);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const [labelWidth, setLabelWidth] = React.useState(0);

  // Sync external changes (e.g. undo, redo, agent updates)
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
      if (onValueChange) onValueChange(text);
      else editor.tf.setNodes({ caption: [{ text }] }, { at: element });
    },
    [editor, element, onValueChange]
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

  // Print one text run so the label and caption share a baseline and a real
  // space, independent of textarea indentation and ResizeObserver timing.
  if (PRINT_MODE) {
    return (
      <div className={cn('whitespace-pre-wrap break-words', align === 'left' ? 'text-left' : 'text-center')}>
        {label && captionValue ? `${label}: ${captionValue}` : label || captionValue}
      </div>
    );
  }

  const textarea = (
    <AutosizeTextarea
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
        align === 'left' ? 'text-left' : 'text-center',
        'print:placeholder:text-transparent',
        className
      )}
      {...props}
      style={label ? { ...props.style, textIndent: labelWidth } : props.style}
    />
  );
  if (!label) return textarea;
  return (
    <div className="relative">
      <CaptionLabel label={captionValue ? `${label}:\u00a0` : `${label} `} text={captionValue || placeholder} align={align} onWidth={setLabelWidth} />
      {textarea}
    </div>
  );
}

/** Grows with its text by CSS where the browser can (the app's Chromium), so opening a document
 * with many captions measures none of them; elsewhere `react-textarea-autosize` measures it. */
const FIELD_SIZING = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content');

const AutosizeTextarea = React.forwardRef<HTMLTextAreaElement, TextareaAutosizeProps>(function AutosizeTextarea(
  { minRows: _minRows, maxRows: _maxRows, cacheMeasurements: _cache, onHeightChange: _onHeight, style, ...props },
  ref
) {
  if (!FIELD_SIZING) return <TextareaAutosize ref={ref} style={style} {...props} />;
  return <textarea ref={ref} rows={1} style={{ ...style, fieldSizing: 'content' } as React.CSSProperties} {...props} />;
});

/**
 * The label laid out as print sets it, "Figure 1: " and then the caption, with
 * the caption itself invisible: the textarea above indents its first line by
 * the label's width, so its text lands where the PDF puts it and wraps there too.
 */
function CaptionLabel({ label, text, align, onWidth }: { label: string; text: string; align: 'center' | 'left'; onWidth: (width: number) => void }) {
  const labelRef = React.useRef<HTMLSpanElement | null>(null);
  React.useLayoutEffect(() => {
    const node = labelRef.current;
    if (!node) return;
    // The observer reports the first width too, after the frame's layout and before it is painted (flushSync
    // draws it in that frame):
    // measuring here instead would lay the page out again for every caption a document opens with.
    const observer = new ResizeObserver(() => flushSync(() => onWidth(node.getBoundingClientRect().width / scaleOf(node))));
    observer.observe(node);
    return () => observer.disconnect();
  }, [label, onWidth]);
  return (
    <div aria-hidden className={cn('pointer-events-none absolute inset-x-0 top-0 break-words', align === 'left' ? 'text-left' : 'text-center', "whitespace-pre-wrap select-none")}>
      <span ref={labelRef} className="ul-caption-label">{label}</span>
      <span className="invisible">{text}</span>
    </div>
  );
}

/** The page is drawn scaled; the label's width is wanted in the page's own pixels. */
function scaleOf(node: HTMLElement): number {
  const sheet = node.closest<HTMLElement>('.ul-sheet');
  if (!sheet || sheet.offsetWidth === 0) return 1;
  return sheet.getBoundingClientRect().width / sheet.offsetWidth || 1;
}

export const CaptionButton = createPrimitiveComponent(Button)({
  propsHook: useCaptionButton,
  stateHook: useCaptionButtonState,
});
