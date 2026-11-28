import { lazy, Suspense, useState } from 'react';
import { BookOpenIcon } from '@phosphor-icons/react';
import { useEditorRef } from 'platejs/react';

import { insertGroups } from '@/components/ui/insert-toolbar-button';
import { useDocumentStore } from '@/editor/document/store';
import { PanelSection, PanelTile, type SetPublishing } from './page-settings-controls';

const CoverPageDialog = lazy(() => import('@/features/cover-page/cover-page-dialog').then((module) => ({ default: module.CoverPageDialog })));

/**
 * Every block and inline element the dock's + menu offers, inserted at the caret (or at the end when there is none),
 * plus the cover page, which is a document setting rather than a node and always prints first.
 */
export function InsertTab() {
  const editor = useEditorRef();
  const setPublishing = useDocumentStore((s) => s.setPublishing) as SetPublishing;
  const hasCover = useDocumentStore((s) => (s.publishing.coverPage as { enabled?: unknown } | undefined)?.enabled === true);
  const [coverOpen, setCoverOpen] = useState(false);

  return (
    <>
      {insertGroups.map(({ group, items }) => (
        <PanelSection key={group} title={group}>
          <div className="grid grid-cols-2 gap-0.5">
            {items.map(({ icon, label, value, onSelect }) => (
              <PanelTile
                key={value}
                icon={icon}
                label={label ?? value}
                onSelect={() => {
                  if (!editor.selection) editor.tf.select(editor.api.end([]));
                  onSelect(editor, value);
                  editor.tf.focus();
                }}
              />
            ))}
          </div>
        </PanelSection>
      ))}
      <PanelSection title="Page">
        <div className="grid grid-cols-2 gap-0.5">
          <PanelTile
            icon={<BookOpenIcon />}
            label="Cover page"
            pressed={hasCover}
            onSelect={() => {
              if (!hasCover) setPublishing((prev) => ({ ...prev, coverPage: { ...prev.coverPage, enabled: true } }));
              setCoverOpen(true);
            }}
          />
        </div>
      </PanelSection>
      {coverOpen && (
        <Suspense fallback={null}>
          <CoverPageDialog open={coverOpen} onOpenChange={setCoverOpen} />
        </Suspense>
      )}
    </>
  );
}
