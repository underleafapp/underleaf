'use client';

import * as React from 'react';
import type { CSSProperties } from 'react';
import { toast } from 'sonner';
import { COVER_FIELD_PLACEHOLDERS, type CoverField } from '@underleaf/document-export/print/print-front';
import { bindEditableField, keepEditorFocus } from '@/components/ui/edit-in-place';
import { Segmented } from '@/components/ui/segmented';
import { useDocumentStore } from '@/editor/document/store';
import { readCoverPage, type CoverPageForm } from './cover-page-form';
import { coverLogoFromFile, pickCoverLogoFile } from './cover-logo';

const CoverPageDialog = React.lazy(() => import('./cover-page-dialog').then((module) => ({ default: module.CoverPageDialog })));

const LAYOUTS = [
  { value: 'centered', label: 'Centered' },
  { value: 'minimal', label: 'Minimal' },
  { value: 'academic', label: 'Academic' },
] as const;

const isCoverField = (value: string | undefined): value is CoverField => !!value && value in COVER_FIELD_PLACEHOLDERS;

/**
 * The cover page on the desk, drawn by the print renderer and edited where it
 * stands: click the title, author or any other line and type. A bar on hover
 * switches the layout, opens the extra details and removes the cover.
 */
export function CoverPageSheet({ html, editable, style }: { html: string; editable: boolean; style: CSSProperties }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const setPublishing = useDocumentStore((s) => s.setPublishing);
  const variant = useDocumentStore((s) => readCoverPage(s.publishing.coverPage).variant);
  const hasLogo = useDocumentStore((s) => !!readCoverPage(s.publishing.coverPage).logo);
  const [detailsOpen, setDetailsOpen] = React.useState(false);

  const updateCover = React.useCallback((patch: Partial<CoverPageForm> & Record<string, unknown>) => {
    setPublishing((prev) => {
      const next: Record<string, unknown> = { ...(prev.coverPage as Record<string, unknown> | undefined), ...patch };
      for (const [key, value] of Object.entries(patch)) if (value === undefined) delete next[key];
      return { ...prev, coverPage: next };
    });
  }, [setPublishing]);

  const chooseLogo = React.useCallback(async () => {
    const file = await pickCoverLogoFile();
    if (!file) return;
    try {
      updateCover({ logo: await coverLogoFromFile(file) });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That image could not be used as a logo.');
    }
  }, [updateCover]);

  // Each render of the cover markup gets its fields wired up again.
  React.useLayoutEffect(() => {
    const root = ref.current;
    if (!root || !editable) return;
    const cleanups: Array<() => void> = [];
    for (const node of root.querySelectorAll<HTMLElement>('[data-cover-field]')) {
      const key = node.dataset.coverField;
      if (!isCoverField(key)) continue;
      node.contentEditable = 'plaintext-only';
      node.setAttribute('role', 'textbox');
      node.setAttribute('aria-label', `Cover ${COVER_FIELD_PLACEHOLDERS[key].toLowerCase()}`);
      node.setAttribute('data-edit-field', '');
      node.spellcheck = true;
      const shown = node.textContent ?? '';
      cleanups.push(bindEditableField(node, () => ({
        value: shown,
        onCommit: (text) => updateCover({ [key]: text.trim() || undefined }),
      })));
    }
    // Clicking the logo replaces it.
    for (const logo of root.querySelectorAll<HTMLImageElement>('img[data-cover-logo]')) {
      logo.alt = 'Cover logo';
      logo.title = 'Replace logo';
      logo.style.cursor = 'pointer';
      const onClick = () => { void chooseLogo(); };
      logo.addEventListener('click', onClick);
      cleanups.push(() => logo.removeEventListener('click', onClick));
    }
    return () => cleanups.forEach((cleanup) => cleanup());
  }, [html, editable, updateCover, chooseLogo]);

  return (
    <div className="group/cover relative" style={style}>
      <div ref={ref} contentEditable={false} className="relative h-full overflow-hidden" dangerouslySetInnerHTML={{ __html: html }} />
      {editable && (
        <div
          data-underleaf-ui
          data-plate-prevent-deselect
          className="surface-floating absolute top-3 right-3 z-10 flex items-center gap-1.5 rounded-full p-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover/cover:opacity-100 max-md:opacity-100"
        >
          <Segmented label="Cover layout" value={variant} options={LAYOUTS} onChange={(next) => updateCover({ variant: next })} className="w-60" />
          {hasLogo
            ? <button type="button" className="menu-row rounded-full px-2.5 py-1 text-xs" onMouseDown={keepEditorFocus} onClick={() => updateCover({ logo: undefined })}>Remove logo</button>
            : <button type="button" className="menu-row rounded-full px-2.5 py-1 text-xs" onClick={() => void chooseLogo()}>Add logo</button>}
          <button type="button" className="menu-row rounded-full px-2.5 py-1 text-xs" onClick={() => setDetailsOpen(true)}>Details…</button>
          <button type="button" className="menu-row rounded-full px-2.5 py-1 text-xs text-destructive" onMouseDown={keepEditorFocus} onClick={() => updateCover({ enabled: false })}>Remove</button>
        </div>
      )}
      {detailsOpen && (
        <React.Suspense fallback={null}>
          <CoverPageDialog open={detailsOpen} onOpenChange={setDetailsOpen} />
        </React.Suspense>
      )}
    </div>
  );
}
