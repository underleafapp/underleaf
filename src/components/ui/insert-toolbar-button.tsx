import { scrollBehavior } from "@/lib/motion"
import { MagnifyingGlassIcon, PlusIcon } from '@underleaf/document-export/product-icons';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { ToolbarButton } from './toolbar';
import { lazy, Suspense, useState } from 'react';
import { BookOpenIcon, TextAaIcon } from '@underleaf/document-export/product-icons';
import { hasTitleBlock } from '@/features/front-matter/title-block-sheet';
import { addTitleBlock } from '@/components/editor/opener-transforms';
import type { PlateEditor } from 'platejs/react';
import { useEditorRef } from 'platejs/react';

import { insertGroups } from '@/components/ui/insert-groups';
import { useDocumentStore } from '@/editor/document/store';
import { useInsertDrag } from '@/features/drag-drop/use-insert-drag';
import { PanelSection } from "@/components/ui/inspector";
import { PanelTile } from '@/features/page-settings/page-settings-controls';

/**
 * Shows the top of the document once the page has drawn a new opener there, with the caret in its first field.
 * Scrolled into view by itself it sat under the header, so inserting seemed to do nothing.
 */
function showPageStart(selector: string) {
  // Later than the menu's own close, which hands the focus back to its button.
  window.setTimeout(() => {
    const opener = document.querySelector(selector);
    opener?.closest('[data-underleaf-editor-scroll]')?.scrollTo({ top: 0, behavior: scrollBehavior() });
    opener?.querySelector<HTMLElement>('[contenteditable="plaintext-only"], [contenteditable="true"]')?.focus({ preventScroll: true });
  }, 200);
}

/** Blocks with settings of their own: inserting one from the panel selects it, so the Format tab shows them. */
const SETTINGS_BLOCKS = new Set(['barchart', 'plot', 'mermaid', 'drawing', 'terminal']);

function selectInsertedBlock(editor: PlateEditor, value: string) {
  if (!SETTINGS_BLOCKS.has(value)) return;
  const index = editor.selection?.anchor.path[0];
  if (index === undefined || index === 0) return;
  const inserted = editor.children[index - 1];
  if (inserted?.type === value) editor.tf.select(editor.api.start([index - 1])!);
}

/** Blocks that belong to the page, not to a spot in the text. */
const PAGE_LEVEL = new Set(['toc', 'pagebreak', 'bibliography']);

type InsertItem = (typeof insertGroups)[number]['items'][number];

const CoverPageDialog = lazy(() =>
  import('@/features/cover-page/cover-page-dialog').then((module) => ({ default: module.CoverPageDialog })),
);

const aliases: Record<string, string> = {
  toc: 'table of contents',
  pagebreak: 'page break',
  mermaid: 'flowchart',
  equation: 'math latex',
  bibliography: 'references',
};

export function InsertToolbarButton() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const search = query.trim().toLowerCase();
  const matches = (label: string) => label.toLowerCase().includes(search);
  const matchesItem = (item: InsertItem) => matches([item.label, item.value, aliases[item.value]].join(' '));
  const close = () => setOpen(false);
  const editor = useEditorRef();
  const hasCover = useDocumentStore(
    (s) => (s.publishing.coverPage as { enabled?: unknown } | undefined)?.enabled === true,
  );
  // Under the older cover setting the front matter fills the cover, so the document has no title block of its own.
  const hasTitle = useDocumentStore((s) => hasTitleBlock(s.publishing.frontMatter)) && !hasCover;
  const documentTitle = useDocumentStore((s) => s.title);
  const [coverOpen, setCoverOpen] = useState(false);
  const drag = useInsertDrag(editor);

  const insertAtCaret = (onSelect: (editor: PlateEditor, value: string) => void, value: string) => {
    if (!editor.selection) editor.tf.select(editor.api.end([]));
    onSelect(editor, value);
    editor.tf.focus();
    selectInsertedBlock(editor, value);
    close();
  };
  const tile = ({ icon, label, value, onSelect }: InsertItem, draggable: boolean) => (
    <PanelTile
      key={value}
      icon={icon}
      label={label}
      onSelect={() => {
        if (drag.wasDragged()) return;
        insertAtCaret(onSelect, value);
      }}
      onPointerDown={
        draggable
          ? (event) =>
              drag.onPointerDown(event, label, () => {
                onSelect(editor, value);
                editor.tf.focus();
                selectInsertedBlock(editor, value);
                close();
              })
          : undefined
      }
    />
  );
  // Page level: the cover and title block are settings that print in a fixed place, contents, page breaks,
  // references and whole pages belong to the page rather than to a spot in the text. They are clicked, never dragged.
  const pageItems = insertGroups.flatMap(({ group, items }) =>
    group === 'Pages'
      ? items.filter((item) => !(hasCover && item.value === 'entry:cover'))
      : items.filter((item) => PAGE_LEVEL.has(item.value)),
  );

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) setQuery('');
          setOpen(next);
        }}
      >
        <PopoverTrigger asChild>
          <ToolbarButton pressed={open} tooltip="Insert" aria-label="Insert" isDropdown>
            <PlusIcon />
            <span className="hidden lg:inline">Insert</span>
          </ToolbarButton>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          sideOffset={10}
          data-insert-picker=""
          aria-label="Insert"
          finalFocus={false}
          onEscapeKeyDown={() => editor.tf.focus()}
          onKeyDown={(event) => {
            if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
            const root = event.currentTarget;
            const target = event.target as HTMLElement;
            const input = root.querySelector<HTMLInputElement>('input');
            const sections = Array.from(root.querySelectorAll<HTMLElement>('.grid-cols-2'))
              .map((grid) => Array.from(grid.querySelectorAll<HTMLButtonElement>('button')))
              .filter((buttons) => buttons.length > 0);
            if (sections.length === 0) return;

            if (target === input) {
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') return;
              event.preventDefault();
              if (event.key === 'ArrowDown') sections[0]![0]?.focus();
              else {
                const last = sections[sections.length - 1]!;
                last[last.length - 1]?.focus();
              }
              return;
            }

            if (!(target instanceof HTMLButtonElement)) return;
            const g = sections.findIndex((buttons) => buttons.includes(target));
            if (g < 0) return;
            const buttons = sections[g]!;
            const i = buttons.indexOf(target);
            event.preventDefault();

            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
              const all = sections.flat();
              const flat = all.indexOf(target);
              const step = event.key === 'ArrowRight' ? 1 : -1;
              all[(flat + step + all.length) % all.length]?.focus();
              return;
            }

            const col = i % 2;
            if (event.key === 'ArrowDown') {
              if (i + 2 < buttons.length) buttons[i + 2]?.focus();
              else if (g + 1 < sections.length) {
                const next = sections[g + 1]!;
                next[Math.min(col, next.length - 1)]?.focus();
              } else if (input) input.focus();
              else sections[0]![Math.min(col, sections[0]!.length - 1)]?.focus();
              return;
            }
            if (i - 2 >= 0) buttons[i - 2]?.focus();
            else if (g - 1 >= 0) {
              const prev = sections[g - 1]!;
              const lastRowStart = Math.floor((prev.length - 1) / 2) * 2;
              prev[Math.min(lastRowStart + col, prev.length - 1)]?.focus();
            } else if (input) input.focus();
            else {
              const last = sections[sections.length - 1]!;
              const lastRowStart = Math.floor((last.length - 1) / 2) * 2;
              last[Math.min(lastRowStart + col, last.length - 1)]?.focus();
            }
          }}
          className="surface-floating flex h-[min(30rem,65dvh,var(--available-height))] w-[min(23rem,94vw)] flex-col overflow-hidden p-0"
        >
          <div className="flex items-center gap-2 border-b px-3 py-2">
            <MagnifyingGlassIcon className="size-4 text-muted-foreground" />
            <input
              aria-label="Search blocks"
              placeholder="Search blocks and pages"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.closest('[data-insert-picker]')?.querySelector('button')?.click();
                }
              }}
              className="min-w-0 flex-1 bg-transparent text-ui outline-none"
            />
          </div>
          <div key={search} className="min-h-0 overflow-y-auto overscroll-contain pb-2">
            {(matches('Title block') || (hasCover && matches('Cover page')) || pageItems.some(matchesItem)) && (
              <PanelSection title="Page">
                <div className="grid grid-cols-2 gap-0.5">
                  {/* A cover from an older document is still a setting that prints first; new covers are blocks (the Pages list below). */}
                  {hasCover && matches('Cover page') && (
                    <PanelTile
                      icon={<BookOpenIcon />}
                      label="Cover page"
                      pressed
                      onSelect={() => {
                        close();
                        setCoverOpen(true);
                        showPageStart('.ul-sheet .ul-cover');
                      }}
                    />
                  )}
                  {/* The title block (title, authors, abstract, keywords) opens the first page; it lives in publishing.frontMatter. */}
                  {matches('Title block') && (
                    <PanelTile
                      icon={<TextAaIcon />}
                      label="Title block"
                      pressed={hasTitle}
                      onSelect={() => {
                        close();
                        // A cover gives the title block its fields and goes: a document opens with one or the other.
                        if (!hasTitle) addTitleBlock(editor, documentTitle);
                        showPageStart('.ul-sheet .ul-front');
                      }}
                    />
                  )}
                  {pageItems.filter(matchesItem).map((item) => tile(item, false))}
                </div>
              </PanelSection>
            )}
            {insertGroups
              .filter(({ group }) => group !== 'Pages')
              .map(({ group, items }) => {
                const shown = items.filter((item) => !PAGE_LEVEL.has(item.value) && matchesItem(item));
                return shown.length === 0 ? null : (
                  <PanelSection key={group} title={group}>
                    <div className="grid grid-cols-2 gap-0.5">
                      {shown.map((item) => tile(item, group !== 'Inline'))}
                    </div>
                  </PanelSection>
                );
              })}
            <p className="hidden px-4 py-5 text-center text-ui text-muted-foreground only:block">
              No matching blocks or pages
            </p>
          </div>
        </PopoverContent>
      </Popover>
      {drag.layer}
      {coverOpen && (
        <Suspense fallback={null}>
          <CoverPageDialog open={coverOpen} onOpenChange={setCoverOpen} />
        </Suspense>
      )}
    </>
  );
}
