import { lazy, Suspense, useState } from 'react';
import { BookOpenIcon, TextAaIcon } from '@phosphor-icons/react';
import { hasTitleBlock } from '@/features/front-matter/title-block-sheet';
import type { PlateEditor } from 'platejs/react';
import { useEditorRef } from 'platejs/react';

import { insertGroups } from '@/components/ui/insert-toolbar-button';
import { useDocumentStore } from '@/editor/document/store';
import { useInsertDrag } from '@/features/drag-drop/use-insert-drag';
import { PanelSection, PanelTile, type SetPublishing } from './page-settings-controls';

/** Brings a page-one element into view once the page has drawn it. */
function scrollToPageStart(selector: string) {
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector(selector)?.scrollIntoView({ block: 'start', behavior: 'smooth' })));
}

/** Blocks with settings of their own: inserting one from the panel selects it, so the Block tab shows them. */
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

const CoverPageDialog = lazy(() => import('@/features/cover-page/cover-page-dialog').then((module) => ({ default: module.CoverPageDialog })));

/**
 * Every block and inline element the dock's + menu offers, inserted at the caret (or at the end when there is none),
 * with the cover page among the pages (a block, so it goes wherever it is dragged; a cover from an older document is still a setting).
 */
export function InsertTab() {
  const editor = useEditorRef();
  const setPublishing = useDocumentStore((s) => s.setPublishing) as SetPublishing;
  const hasCover = useDocumentStore((s) => (s.publishing.coverPage as { enabled?: unknown } | undefined)?.enabled === true);
  const hasTitle = useDocumentStore((s) => hasTitleBlock(s.publishing.frontMatter));
  const documentTitle = useDocumentStore((s) => s.title);
  const [coverOpen, setCoverOpen] = useState(false);
  const drag = useInsertDrag(editor);

  const insertAtCaret = (onSelect: (editor: PlateEditor, value: string) => void, value: string) => {
    if (!editor.selection) editor.tf.select(editor.api.end([]));
    onSelect(editor, value);
    editor.tf.focus();
    selectInsertedBlock(editor, value);
  };
  const tile = ({ icon, label, value, onSelect }: InsertItem, draggable: boolean) => (
    <PanelTile
      key={value}
      icon={icon}
      label={label ?? value}
      onSelect={() => {
        if (drag.wasDragged()) return;
        insertAtCaret(onSelect, value);
      }}
      onPointerDown={draggable ? (event) => drag.onPointerDown(event, label ?? value, () => {
        onSelect(editor, value);
        editor.tf.focus();
        selectInsertedBlock(editor, value);
      }) : undefined}
    />
  );
  // Page level: the cover and title block are settings that print in a fixed place, contents, page breaks,
  // references and whole pages belong to the page rather than to a spot in the text. They are clicked, never dragged.
  const pageItems = insertGroups.flatMap(({ group, items }) => (group === 'Pages' ? items.filter((item) => !(hasCover && item.value === 'entry:cover')) : items.filter((item) => PAGE_LEVEL.has(item.value))));

  return (
    <>
      <PanelSection title="Page">
        <div className="grid grid-cols-2 gap-0.5">
          {/* A cover from an older document is still a setting that prints first; new covers are blocks (the Pages list below). */}
          {hasCover && (
            <PanelTile
              icon={<BookOpenIcon />}
              label="Cover page"
              pressed
              onSelect={() => {
                setCoverOpen(true);
                scrollToPageStart('.ul-sheet .ul-cover');
              }}
            />
          )}
          {/* The title block (title, authors, abstract, keywords) opens the first page; it lives in publishing.frontMatter. */}
          <PanelTile
            icon={<TextAaIcon />}
            label="Title block"
            pressed={hasTitle}
            onSelect={() => {
              if (!hasTitle) setPublishing((prev) => ({ ...prev, frontMatter: { title: documentTitle.trim() || 'Untitled' } }));
              scrollToPageStart('.ul-sheet .ul-front');
            }}
          />
          {pageItems.map((item) => tile(item, false))}
        </div>
      </PanelSection>
      {insertGroups.filter(({ group }) => group !== 'Pages').map(({ group, items }) => {
        const shown = items.filter((item) => !PAGE_LEVEL.has(item.value));
        return shown.length === 0 ? null : (
          <PanelSection key={group} title={group}>
            <div className="grid grid-cols-2 gap-0.5">{shown.map((item) => tile(item, group !== 'Inline'))}</div>
          </PanelSection>
        );
      })}
      {drag.layer}
      {coverOpen && (
        <Suspense fallback={null}>
          <CoverPageDialog open={coverOpen} onOpenChange={setCoverOpen} />
        </Suspense>
      )}
    </>
  );
}
