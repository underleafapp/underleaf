import { lazy, Suspense, useState } from 'react';
import { BookOpenIcon, TextAaIcon } from '@phosphor-icons/react';
import { hasTitleBlock } from '@/features/front-matter/title-block-sheet';
import type { PlateEditor } from 'platejs/react';
import { useEditorRef } from 'platejs/react';

import { insertGroups } from '@/components/ui/insert-toolbar-button';
import { useDocumentStore } from '@/editor/document/store';
import { PanelSection, PanelTile, type SetPublishing } from './page-settings-controls';

/** Brings a page-one element into view once the page has drawn it. */
function scrollToPageStart(selector: string) {
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector(selector)?.scrollIntoView({ block: 'start', behavior: 'smooth' })));
}

/** Blocks with settings of their own: inserting one from the panel selects it, so the Block tab shows them. */
const SETTINGS_BLOCKS = new Set(['barchart', 'plot', 'mermaid', 'drawing']);

function selectInsertedBlock(editor: PlateEditor, value: string) {
  if (!SETTINGS_BLOCKS.has(value)) return;
  const index = editor.selection?.anchor.path[0];
  if (index === undefined || index === 0) return;
  const inserted = editor.children[index - 1];
  if (inserted?.type === value) editor.tf.select(editor.api.start([index - 1])!);
}

const CoverPageDialog = lazy(() => import('@/features/cover-page/cover-page-dialog').then((module) => ({ default: module.CoverPageDialog })));

/**
 * Every block and inline element the dock's + menu offers, inserted at the caret (or at the end when there is none),
 * with the cover page among the pages: it is a document setting rather than a node and always prints first.
 */
export function InsertTab() {
  const editor = useEditorRef();
  const setPublishing = useDocumentStore((s) => s.setPublishing) as SetPublishing;
  const hasCover = useDocumentStore((s) => (s.publishing.coverPage as { enabled?: unknown } | undefined)?.enabled === true);
  const hasTitle = useDocumentStore((s) => hasTitleBlock(s.publishing.frontMatter));
  const documentTitle = useDocumentStore((s) => s.title);
  const [coverOpen, setCoverOpen] = useState(false);

  return (
    <>
      {insertGroups.map(({ group, items }) => (
        <PanelSection key={group} title={group}>
          <div className="grid grid-cols-2 gap-0.5">
            {group === 'Pages' && (
              // The cover is a document setting, not a block: it always prints first and is edited on the page.
              <PanelTile
                icon={<BookOpenIcon />}
                label="Cover page"
                pressed={hasCover}
                onSelect={() => {
                  if (!hasCover) setPublishing((prev) => ({ ...prev, coverPage: { ...prev.coverPage, enabled: true } }));
                  else setCoverOpen(true);
                  scrollToPageStart('.ul-sheet .ul-cover');
                }}
              />
            )}
            {group === 'Pages' && (
              // The title block (title, authors, abstract, keywords) opens the first page; it is stored in
              // publishing.frontMatter and edited on the page.
              <PanelTile
                icon={<TextAaIcon />}
                label="Title block"
                pressed={hasTitle}
                onSelect={() => {
                  if (!hasTitle) setPublishing((prev) => ({ ...prev, frontMatter: { title: documentTitle.trim() || 'Untitled' } }));
                  scrollToPageStart('.ul-sheet .ul-front');
                }}
              />
            )}
            {items.map(({ icon, label, value, onSelect }) => (
              <PanelTile
                key={value}
                icon={icon}
                label={label ?? value}
                onSelect={() => {
                  if (!editor.selection) editor.tf.select(editor.api.end([]));
                  onSelect(editor, value);
                  editor.tf.focus();
                  selectInsertedBlock(editor, value);
                }}
              />
            ))}
          </div>
        </PanelSection>
      ))}
      {coverOpen && (
        <Suspense fallback={null}>
          <CoverPageDialog open={coverOpen} onOpenChange={setCoverOpen} />
        </Suspense>
      )}
    </>
  );
}
