'use client';

import * as React from 'react';
import type { CSSProperties } from 'react';
import { cleanNumberText, type EditPath, type EditTextOptions, type EntryEditKit } from '@underleaf/document-export/entry-pages';
import { toast } from 'sonner';
import { Plus, XIcon } from '@/components/ui/icons';
import { cn } from '@/lib/utils';
import { coverLogoFromFile, pickCoverLogoFile } from '@/features/cover-page/cover-logo';

/**
 * Text edited in place on the page: a plain-text field that looks exactly like
 * the printed text around it. It sits inside a block the editor treats as one
 * unit (contentEditable false), so its own events are stopped at the field and
 * never reach the editor, which would otherwise select the whole block, start a
 * block selection on drag, or read the keystrokes as document edits.
 */

/** The field to focus once it appears, after Enter added a list item. */
let pendingFocus: string | null = null;

/** Events the editor listens for on its root; a field keeps them to itself. */
const ISOLATED_EVENTS = ['beforeinput', 'input', 'keyup', 'keypress', 'paste', 'copy', 'cut', 'drop', 'dragstart', 'compositionstart', 'compositionupdate', 'compositionend', 'mousedown', 'mouseup', 'click', 'dblclick', 'pointerdown'] as const;

/** onMouseDown for a button on the page: a click leaves the caret where it was, so Cmd+Z still reaches the editor. */
export const keepEditorFocus = (event: React.MouseEvent) => event.preventDefault();

export interface EditableTextProps extends EditTextOptions {
  /** Unique on the page, used to put the caret back in a field that was just added. */
  fieldKey: string;
  value: string;
  readOnly?: boolean;
  onCommit: (value: string) => void;
  style?: CSSProperties;
}

function placeCaretAtEnd(node: HTMLElement) {
  node.focus();
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(node);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Enter in a field moves on to the next field of the same block; the last one just finishes. */
export function focusNextField(node: HTMLElement): void {
  const scope = node.parentElement?.closest<HTMLElement>('[contenteditable="false"], .ul-cover, .ul-front') ?? node.parentElement;
  const fields = scope ? [...scope.querySelectorAll<HTMLElement>('[data-edit-field]')] : [];
  const next = fields[fields.indexOf(node) + 1];
  if (next) placeCaretAtEnd(next);
  else node.blur();
}

export interface FieldHandlers {
  value: string;
  multiline?: boolean;
  onCommit: (value: string) => void;
  onEnter?: () => void;
  onEmptyBackspace?: () => void;
}

/**
 * Make `node` a plain-text field in place: typing (after a short pause), Enter
 * (or Cmd+Enter when multiline) and leaving the field save it, Escape puts the stored text back. `get`
 * returns the current handlers, so they can change without re-binding.
 * Returns the cleanup.
 */
export function bindEditableField(node: HTMLElement, get: () => FieldHandlers): () => void {
  const read = () => {
    const text = node.innerText.replace(/\u00a0/g, ' ');
    return get().multiline ? text.replace(/\n+$/, '') : text.replace(/\s*\n\s*/g, ' ');
  };
  const commit = () => {
    const text = read();
    if (text !== get().value) get().onCommit(text);
  };
  const stop = (event: Event) => event.stopPropagation();
  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    const { multiline: isMultiline, onEnter: enter, onEmptyBackspace: emptyBackspace } = get();
    if (event.key === 'Escape') {
      event.preventDefault();
      node.textContent = get().value;
      node.blur();
    } else if (event.key === 'Enter' && !(isMultiline && !event.metaKey && !event.ctrlKey)) {
      event.preventDefault();
      commit();
      if (enter) enter();
      else focusNextField(node);
    } else if (event.key === 'Backspace' && emptyBackspace && read() === '') {
      event.preventDefault();
      emptyBackspace();
    }
  };
  // Typst draws the page from the stored text, so typing is saved as it goes (after a short pause,
  // so a word is one step to undo), and the page shows it while the field is still being edited.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onInput = () => {
    clearTimeout(timer);
    timer = setTimeout(commit, 120);
  };
  const onBlur = () => {
    clearTimeout(timer);
    commit();
  };
  node.addEventListener('keydown', onKeyDown);
  node.addEventListener('input', onInput);
  node.addEventListener('blur', onBlur);
  for (const type of ISOLATED_EVENTS) node.addEventListener(type, stop);
  return () => {
    clearTimeout(timer);
    node.removeEventListener('keydown', onKeyDown);
    node.removeEventListener('input', onInput);
    node.removeEventListener('blur', onBlur);
    for (const type of ISOLATED_EVENTS) node.removeEventListener(type, stop);
  };
}

/** Put the caret in the field `fieldKey` once it appears, e.g. an optional field just asked for. */
export function focusFieldWhenShown(fieldKey: string) {
  pendingFocus = fieldKey;
}

export function EditableText({ fieldKey, value, placeholder, multiline, readOnly, style, display, onCommit, onEnter, onEmptyBackspace }: EditableTextProps) {
  const ref = React.useRef<HTMLSpanElement>(null);
  // With a display (typeset math), the text shows only while it is being edited.
  const [active, setActive] = React.useState(false);
  const hasDisplay = !!display;
  const showDisplay = hasDisplay && !!value && !active;
  // The latest props, read by the native listeners without re-binding them.
  const latest = React.useRef({ value, multiline, onCommit, onEnter, onEmptyBackspace });
  latest.current = { value, multiline, onCommit, onEnter, onEmptyBackspace };

  // Show the stored value unless the person is typing in this field, then take the caret if this
  // field was just added. Checked on every render: list rows are keyed by position, so a new row
  // can arrive in a field that was already on the page.
  React.useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    // `textContent` first: `innerText` lays the page out, and this runs on every render of every field.
    const differs = () => node.textContent !== value && node.innerText !== value;
    if (document.activeElement !== node && differs()) node.textContent = value;
    if (pendingFocus === fieldKey) {
      pendingFocus = null;
      if (differs()) node.textContent = value;
      placeCaretAtEnd(node);
    }
  });

  React.useLayoutEffect(() => {
    if (active && ref.current && document.activeElement !== ref.current) placeCaretAtEnd(ref.current);
  }, [active]);

  React.useEffect(() => {
    const node = ref.current;
    if (!node || !hasDisplay) return;
    const onBlur = () => setActive(false);
    node.addEventListener('blur', onBlur);
    return () => node.removeEventListener('blur', onBlur);
  }, [hasDisplay]);

  React.useEffect(() => {
    const node = ref.current;
    if (!node || readOnly) return;
    return bindEditableField(node, () => latest.current);
  }, [readOnly]);

  if (readOnly) return value ? <span style={style}>{display ?? value}</span> : null;
  const field = (
    <span
      ref={ref}
      hidden={showDisplay || undefined}
      role="textbox"
      aria-label={placeholder}
      aria-multiline={multiline || undefined}
      data-edit-field=""
      data-edit-key={fieldKey}
      data-placeholder={placeholder}
      data-plate-prevent-deselect
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck
      style={{ whiteSpace: multiline ? 'pre-wrap' : undefined, ...style }}
    />
  );
  if (!display) return field;
  const stop = (event: React.SyntheticEvent) => event.stopPropagation();
  // One structure either way, so the field keeps its node (and its listeners) as it shows and hides.
  return (
    <>
      {showDisplay ? <span
        role="button"
        tabIndex={0}
        aria-label={`Edit ${placeholder ?? 'text'}`}
        data-edit-field=""
        data-edit-display=""
        style={style}
        onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
        onPointerDown={stop}
        onClick={(event) => { event.stopPropagation(); setActive(true); }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Enter') { event.preventDefault(); setActive(true); }
        }}
      >
        {display}
      </span> : null}
      {field}
    </>
  );
}

type Json = Record<string, unknown> | unknown[];

/** `root` with the value at `path` replaced by `update(old)`; objects and arrays are copied along the way. */
export function updateIn(root: unknown, path: EditPath, update: (value: unknown) => unknown): unknown {
  if (path.length === 0) return update(root);
  const [head, ...rest] = path;
  if (typeof head === 'number') {
    const list = Array.isArray(root) ? [...root] : [];
    list[head] = updateIn(list[head], rest, update);
    return list;
  }
  const record: Record<string, unknown> = root && typeof root === 'object' && !Array.isArray(root) ? { ...(root as Record<string, unknown>) } : {};
  const next = updateIn(record[head], rest, update);
  // Empty text is dropped from objects so stored blocks stay small; list items keep their place.
  if (next === '' || next === undefined) delete record[head];
  else record[head] = next;
  return record;
}

const CONTROL = 'inline-flex select-none items-center gap-1 rounded-full px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground';

/**
 * The edit kit for one record block in the editor: every piece of text is an
 * EditableText, and lists get add and remove controls. `read()` returns the
 * block as it is now (two writes can follow each other before a render, as
 * when Enter saves a bullet and adds the next one); `write(key, value)` stores
 * one top-level field of the block (undefined removes it).
 */
export function createEditKit({ id, read, readOnly, write, revealed }: { id: string; read: () => Record<string, unknown>; readOnly: boolean; write: (key: string, value: unknown) => void; revealed?: ReadonlySet<string> }): EntryEditKit {
  const store = (path: EditPath, update: (value: unknown) => unknown) => {
    const [key, ...rest] = path;
    if (typeof key !== 'string') return;
    const next = updateIn(read()[key], rest, update);
    const empty = next === '' || next === undefined || (Array.isArray(next) && next.length === 0);
    write(key, empty ? undefined : next as Json);
  };
  const listAt = (path: EditPath, update: (list: unknown[]) => unknown[]) =>
    store(path, (value) => update(Array.isArray(value) ? [...value] : []));
  const removeAt = (path: EditPath) => {
    const index = path[path.length - 1];
    if (typeof index !== 'number') return;
    listAt(path.slice(0, -1), (list) => list.filter((_, at) => at !== index));
  };
  const keyOf = (path: EditPath) => `${id}:${path.join('.')}`;

  return {
    editing: !readOnly,
    shows: (key) => !readOnly && !!revealed?.has(key),
    text: (path, value, options) => (
      <EditableText
        key={keyOf(path)}
        fieldKey={keyOf(path)}
        value={value}
        readOnly={readOnly}
        {...options}
        onCommit={(text) => store(path, () => (options?.numeric ? cleanNumberText(text) : text))}
      />
    ),
    image: (path, value, { label, style }) => {
      if (readOnly) return value ? <img src={value} alt="" style={style} /> : null;
      const choose = async () => {
        const file = await pickCoverLogoFile();
        if (!file) return;
        try {
          const url = await coverLogoFromFile(file, label);
          store(path, () => url);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : `That image could not be used as a ${label}.`);
        }
      };
      const click = (event: React.MouseEvent) => { event.stopPropagation(); void choose(); };
      if (!value) {
        return (
          // The whole empty space is the target; the control shows while the pointer is over it.
          <button type="button" data-underleaf-ui data-edit-control="" className={cn(CONTROL, 'h-full w-full items-end rounded-md pb-1 opacity-0 hover:opacity-100 focus-visible:opacity-100')} onMouseDown={(event) => event.preventDefault()} onClick={click}>
            <Plus className="size-3" /> Add {label}
          </button>
        );
      }
      return (
        <span className="group/edit-image relative inline-block max-w-full" data-underleaf-ui>
          <img src={value} alt={label} title={`Replace ${label}`} style={{ ...style, cursor: 'pointer' }} onMouseDown={(event) => event.preventDefault()} onClick={click} />
          <button
            type="button"
            aria-label={`Remove ${label}`}
            title={`Remove ${label}`}
            data-edit-remove=""
            className="absolute -top-1 -right-5 inline-flex size-4.5 items-center justify-center rounded-full text-muted-foreground opacity-0 group-hover/edit-image:opacity-100 focus-visible:opacity-100 hover:bg-fill-hover hover:text-destructive"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => { event.stopPropagation(); store(path, () => undefined); }}
          >
            <XIcon className="size-3" />
          </button>
        </span>
      );
    },
    add: (path, item, label) => readOnly ? null : (
      <button
        type="button"
        data-underleaf-ui
        data-edit-control=""
        className={CONTROL}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.stopPropagation();
          const length = (() => {
            let value: unknown = read();
            for (const step of path) value = (value as Record<string | number, unknown> | undefined)?.[step];
            return Array.isArray(value) ? value.length : 0;
          })();
          // Put the caret in the new item's first field.
          pendingFocus = keyOf(typeof item === 'string' ? [...path, length] : [...path, length, firstField(path)]);
          listAt(path, (list) => [...list, structuredClone(item)]);
        }}
      >
        <Plus className="size-3" /> {label}
      </button>
    ),
    remove: (path, label) => readOnly ? null : (
      <button
        type="button"
        aria-label={`Remove ${label}`}
        title={`Remove ${label}`}
        data-underleaf-ui
        data-edit-remove=""
        className="absolute top-[0.15em] -left-6 inline-flex size-4.5 items-center justify-center rounded-full text-muted-foreground hover:bg-fill-hover hover:text-destructive"
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => { event.stopPropagation(); removeAt(path); }}
      >
        <XIcon className="size-3" />
      </button>
    ),
    insert: (path, index, item, focus) => {
      if (focus) pendingFocus = keyOf(focus);
      listAt(path, (list) => [...list.slice(0, index), structuredClone(item), ...list.slice(index)]);
    },
    removeAt: (path) => {
      const index = path[path.length - 1];
      // Backspace in an empty item moves the caret to the end of the one before it.
      if (typeof index === 'number' && index > 0) pendingFocus = keyOf([...path.slice(0, -1), index - 1]);
      removeAt(path);
    },
  };
}

/** The field a new list item is edited through first, by what the list holds. */
function firstField(path: EditPath): string {
  const list = path[path.length - 1];
  if (list === 'items') return 'description';
  if (list === 'lines' || list === 'links') return 'label';
  if (list === 'authors' || list === 'signers') return 'name';
  if (list === 'figures') return 'value';
  if (list === 'milestones') return 'date';
  return 'title';
}
