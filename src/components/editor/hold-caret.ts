import type { PlateEditor } from 'platejs/react';

/** How long the hold lasts at most: a commit lands well within it, even in a long document on a slow machine. */
const HOLD_MS = 1500;

/**
 * Keeps keys typed right after a command moved the caret where the command put it.
 *
 * A command that inserts a block and puts the caret in it (a footnote from the slash menu) changes the editor's
 * selection at once, but the browser's caret only follows when React has drawn the new block. Keys typed in
 * between carry the old caret as their target, and Slate believes the browser: the text went back into the
 * paragraph the command was run from. Until the browser's caret matches the editor's selection, this types the
 * text at the editor's selection itself, then moves the browser's caret there and lets go.
 */
export function holdCaretUntilPainted(editor: PlateEditor): void {
  if (typeof document === 'undefined') return;
  const started = performance.now();
  let done = false;
  // Where the command put the caret, moved along by what is typed there. Slate may take the browser's stale caret
  // back as the selection meanwhile (when the focus returns to the page), so the hold puts it back each time.
  const target = editor.selection ? editor.api.pointRef(editor.selection.focus) : undefined;
  if (!target) return;
  const restore = () => {
    const at = target.current;
    if (!at) return finish();
    const sel = editor.selection;
    if (!sel || sel.anchor.offset !== at.offset || sel.focus.offset !== at.offset
      || sel.anchor.path.join() !== at.path.join() || sel.focus.path.join() !== at.path.join()) editor.tf.select(at);
  };

  /** The editor's selection as a DOM range, once it is drawn. */
  const wanted = (): Range | undefined => {
    if (!editor.selection) return undefined;
    try {
      return editor.api.toDOMRange(editor.selection) ?? undefined;
    } catch {
      return undefined;
    }
  };
  const matches = (range: Range): boolean => {
    const current = document.getSelection();
    if (!current || current.rangeCount === 0) return false;
    const at = current.getRangeAt(0);
    return at.startContainer === range.startContainer && at.startOffset === range.startOffset
      && at.endContainer === range.endContainer && at.endOffset === range.endOffset;
  };

  const type = (text: string) => {
    restore();
    if (!done) editor.tf.insertText(text);
  };
  const onBeforeInput = (event: Event) => {
    const input = event as InputEvent;
    restore();
    if (done) return;
    const range = wanted();
    if (range && matches(range)) return finish();
    if (input.inputType !== 'insertText' || !input.data) return finish();
    event.preventDefault();
    event.stopImmediatePropagation();
    type(input.data);
  };
  // With the focus outside the editor (the menu's input just went), a key makes no input event at all.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Shift') return;
    // Any other key (arrows, Backspace, shortcuts) means the person is steering the caret themselves.
    if (event.key.length !== 1 || event.metaKey || event.ctrlKey || event.altKey) return finish();
    const root = editor.api.toDOMNode(editor);
    if (!root || root.contains(document.activeElement)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    type(event.key);
  };

  const finish = () => {
    if (done) return;
    done = true;
    document.removeEventListener('beforeinput', onBeforeInput, true);
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('pointerdown', finish, true);
    target.unref();
  };

  // Each frame: once the selection is drawn, give the browser's caret and the focus to it, and stop holding.
  const tick = () => {
    if (done) return;
    restore();
    if (done) return;
    const range = wanted();
    const root = editor.api.toDOMNode(editor);
    if (range && root) {
      if (!root.contains(document.activeElement)) root.focus({ preventScroll: true });
      const current = document.getSelection();
      if (current && !matches(range)) current.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
      if (matches(range) && root.contains(document.activeElement)) return finish();
    }
    if (performance.now() - started > HOLD_MS) return finish();
    requestAnimationFrame(tick);
  };

  document.addEventListener('beforeinput', onBeforeInput, true);
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('pointerdown', finish, true);
  requestAnimationFrame(tick);
}
