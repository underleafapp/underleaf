'use client';

import { useState, type ReactNode } from 'react';
import { ArrowUpIcon, CaretDownIcon } from '@underleaf/document-export/product-icons';

import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { MORE_QUICK_EDITS, QUICK_EDITS, type QuickEdit } from './quick-edit';

const chip = 'flex h-7 shrink-0 cursor-default items-center gap-1 rounded-md bg-fill-hover px-2.5 text-ui text-foreground transition-colors hover:bg-fill-pressed ui-focus';

/**
 * The one place to ask for a change: beside the selection, or above the toolbar when nothing is selected. A line to
 * type in, and with text selected the usual edits below it.
 */
export function AskChipiBox({ label = 'Ask Chipi', placeholder, sendLabel = 'Send', quickEdits, working, onSend, onQuickEdit, onStop, onClose, className, children }: {
  label?: string;
  placeholder: string;
  sendLabel?: string;
  quickEdits: boolean;
  /** What is being done right now, in place of the edits. */
  working?: string;
  onSend: (prompt: string) => void;
  onQuickEdit: (edit: QuickEdit) => void;
  onStop?: () => void;
  onClose: () => void;
  className?: string;
  children?: ReactNode;
}) {
  const [text, setText] = useState('');
  const [more, setMore] = useState(false);
  const send = () => {
    const prompt = text.trim();
    if (!prompt || working) return;
    setText('');
    onSend(prompt);
  };
  return (
    <form
      aria-label={label}
      data-underleaf-ui
      onSubmit={(event) => { event.preventDefault(); send(); }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      className={cn('flex flex-col gap-2.5 p-3', className)}
    >
      <div className="flex items-end gap-2">
        <textarea
          autoFocus
          rows={1}
          aria-label={placeholder.replace(/…$/, '')}
          placeholder={placeholder}
          value={text}
          disabled={Boolean(working)}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            send();
          }}
          className="field-sizing-content max-h-40 min-h-7 min-w-0 flex-1 resize-none bg-transparent py-1 text-sm leading-5 text-foreground outline-none placeholder:text-muted-foreground"
        />
        <button
          type="submit"
          aria-label={sendLabel}
          title={sendLabel}
          disabled={!text.trim() || Boolean(working)}
          className="flex size-7 shrink-0 cursor-default items-center justify-center rounded-md bg-brand text-brand-foreground transition-opacity ui-focus hover:bg-brand/90 disabled:opacity-40"
        >
          <ArrowUpIcon className="size-4" />
        </button>
      </div>
      {working ? (
        <div role="status" className="flex h-7 items-center gap-2 text-ui text-muted-foreground">
          <Spinner size="sm" aria-hidden />
          <span className="flex-1">{working}</span>
          {onStop && <button type="button" className={chip} onClick={onStop}>Stop</button>}
        </div>
      ) : quickEdits && (
        <div className="flex flex-wrap gap-1.5">
          {[...QUICK_EDITS, ...(more ? MORE_QUICK_EDITS : [])].map((edit) => (
            <button key={edit.label} type="button" className={chip} onClick={() => onQuickEdit(edit)}>{edit.label}</button>
          ))}
          {!more && <button type="button" className={chip} onClick={() => setMore(true)}>More<CaretDownIcon className="size-3" /></button>}
        </div>
      )}
      {children}
    </form>
  );
}
