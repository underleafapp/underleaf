'use client';

import * as React from 'react';
import type { PlateElementProps } from 'platejs/react';
import { PlateElement, useEditorRef, useEditorSelector, useReadOnly } from 'platejs/react';
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, CITATION_STYLES, type BibliographyEntry, type CitationStyle } from '@underleaf/document-core/references';
import { bibliographyRunsText, formatBibliographyRuns } from '@underleaf/document-core/bibliography-format';
import { isNumericCitationStyle } from '@underleaf/document-core/citation-format';
import { BibliographyEntryForm } from '@/components/ui/bibliography-entry-form';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BlockEditorPopover } from './block-editor-popover';
import { BibliographyImportPanel } from '@/components/ui/bibliography-import-panel';
import { BracesIcon, PlusIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/plate/button';
import { useDocumentStore } from '@/editor/document/store';
import { entryToDraft } from '@/editor/features/references/bibliography-fields';
import { findCitesOf, renameCiteKey } from '@/components/editor/reference-transforms';
import { numberingFor } from '@/editor/features/references/numbering';

type NodeRecord = Record<string, unknown>;

const DATA_KEYS = ['title', 'style', 'entries'] as const;
export const CITATION_STYLE_LABELS: Record<string, string> = {
  ieee: 'IEEE',
  apa: 'APA',
  'chicago-author-date': 'Chicago (author-date)',
  mla: 'MLA',
  nature: 'Nature',
  vancouver: 'Vancouver',
  'harvard-cite-them-right': 'Harvard',
  'association-for-computing-machinery': 'ACM',
  'american-physics-society': 'APS',
  'springer-basic': 'Springer',
};

const toolbarButton = 'h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground';

/** Entries are edited as a list of forms, validated by the same schema agents use. */
export function BibliographyElement(props: PlateElementProps) {
  const editor = useEditorRef();
  const readOnly = useReadOnly();
  const publishing = useDocumentStore((state) => state.publishing);
  const element = props.element as NodeRecord;
  // `null`: closed; a key edits that entry; `new` adds one.
  const [editing, setEditing] = React.useState<string | 'new' | null>(null);
  const [panel, setPanel] = React.useState<'import' | 'json' | null>(null);
  const headerRef = React.useRef<HTMLDivElement>(null);
  const [draft, setDraft] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const parsed = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(element);
  const entries = parsed.success ? parsed.data.entries : undefined;
  const style = parsed.success ? parsed.data.style ?? 'ieee' : 'ieee';
  const savedTitle = parsed.success ? parsed.data.title ?? 'References' : 'References';
  const [title, setTitle] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<string | null>(null);

  const rawKeys = React.useMemo(() => (Array.isArray(element.entries) ? element.entries.flatMap((entry) => (typeof entry?.key === 'string' ? [entry.key as string] : [])) : []), [element.entries]);
  // Primitives only, so typing elsewhere does not re-render the bibliography.
  const usage = useEditorSelector((current) => {
    const numbering = numberingFor(current.children, publishing);
    const primary = numbering.index.bibliographyId === element.id;
    return JSON.stringify({ primary, order: numbering.citationOrder, uncited: rawKeys.filter((key) => !numbering.index.citedKeys.has(key)).length });
  }, [publishing, element.id, rawKeys]);
  const { primary, order, uncited } = JSON.parse(usage) as { primary: boolean; order: string[]; uncited: number };
  const numeric = isNumericCitationStyle(style);

  const commit = (data: { entries?: BibliographyEntry[]; style?: string; title?: string }) => {
    const path = editor.api.findPath(props.element);
    if (path) editor.tf.setNodes(data, { at: path });
  };
  const saveEntry = (key: string | 'new', entry: BibliographyEntry) => {
    if (!entries) return;
    const next = key === 'new' ? [...entries, entry] : entries.map((existing) => (existing.key === key ? entry : existing));
    // A renamed key takes its citations with it; otherwise they would render as [?].
    if (key !== 'new' && key !== entry.key) renameCiteKey(editor, key, entry.key, () => commit({ entries: next }));
    else commit({ entries: next });
    setEditing(null);
  };
  const removeEntry = (key: string) => {
    if (!entries) return;
    // Deleting a cited entry leaves [?] in the text and an error in the PDF, so confirm first.
    const cites = findCitesOf(editor.children, key).length;
    if (cites > 0 && confirmDelete !== key) {
      setConfirmDelete(key);
      return;
    }
    commit({ entries: entries.filter((entry) => entry.key !== key) });
    setConfirmDelete(null);
    setEditing(null);
  };
  const openJson = () => {
    setDraft(JSON.stringify(Object.fromEntries(DATA_KEYS.flatMap((key) => element[key] === undefined ? [] : [[key, element[key]]])), null, 2));
    setError(null);
    setPanel('json');
  };
  const applyJson = () => {
    let json: unknown;
    try {
      json = JSON.parse(draft);
    } catch {
      setError('Data must be valid JSON.');
      return;
    }
    const result = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse({ ...(json as object), type: 'bibliography' });
    if (!result.success) {
      const issue = result.error.issues[0];
      setError(`${issue.path.length ? `${issue.path.join('.')}: ` : ''}${issue.message}`);
      return;
    }
    const path = editor.api.findPath(props.element);
    if (!path) return;
    editor.tf.setNodes(Object.fromEntries(DATA_KEYS.map((key) => [key, (result.data as NodeRecord)[key]])), { at: path });
    setPanel(null);
  };
  const keys = new Set(entries?.map((entry) => entry.key));
  const toggle = (next: 'import' | 'json') => (panel === next ? setPanel(null) : next === 'json' ? openJson() : setPanel('import'));
  const uiProps = { 'data-underleaf-ui': true, 'data-plate-prevent-deselect': true, 'data-plate-prevent-unselect': true } as const;

  return (
    <PlateElement {...props} className="my-4 select-none" attributes={{ ...props.attributes, contentEditable: false, 'data-plate-open-context-menu': true }}>
      {/* No card: the list reads as the document's reference section. Its controls appear on hover or focus, or while a panel is open. */}
      <div className="group/bib text-sm" contentEditable={false}>
        <div ref={headerRef} className="mb-1.5 flex flex-wrap items-center gap-1.5">
          {readOnly ? (
            savedTitle && <p className="mr-auto text-base font-semibold">{savedTitle}</p>
          ) : (
            <Input
              {...uiProps}
              aria-label="Bibliography title"
              placeholder="No title"
              value={title ?? savedTitle}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => { if (title !== null && title !== savedTitle) commit({ title }); setTitle(null); }}
              onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
              className="-ml-1.5 mr-auto h-7 max-w-64 border-transparent bg-transparent px-1.5 text-base font-semibold shadow-none hover:bg-fill-hover focus-visible:bg-muted/50 dark:bg-transparent"
            />
          )}
          {!readOnly && (
            <div className={cn('flex items-center gap-0.5', !panel && editing === null && 'opacity-0 transition-opacity duration-150 group-hover/bib:opacity-100 group-focus-within/bib:opacity-100 max-md:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none')}>
              <Select value={style} onValueChange={(next) => { if (next) commit({ style: next }); }}>
                <SelectTrigger {...uiProps} size="sm" aria-label="Citation style" className="h-7 gap-1 bg-transparent px-2 text-xs text-muted-foreground shadow-none hover:bg-muted hover:text-foreground dark:bg-transparent">
                  <SelectValue>{CITATION_STYLE_LABELS[style] ?? style}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end">
                  {CITATION_STYLES.map((value) => <SelectItem key={value} value={value}>{CITATION_STYLE_LABELS[value] ?? value}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button {...uiProps} type="button" variant="ghost" size="sm" disabled={!entries} onClick={() => setEditing('new')} className={toolbarButton}><PlusIcon className="size-3.5" />Add entry</Button>
              <Button {...uiProps} type="button" variant="ghost" size="sm" aria-pressed={panel === 'import'} onClick={() => toggle('import')} className={toolbarButton}>{panel === 'import' ? 'Close import' : 'Import BibTeX'}</Button>
              <Button {...uiProps} type="button" variant="ghost" size="icon" aria-label={panel === 'json' ? 'Close bibliography data' : 'Edit bibliography data'} title="Edit as JSON" aria-pressed={panel === 'json'} onClick={() => toggle('json')} className="size-7 text-muted-foreground hover:bg-muted hover:text-foreground"><BracesIcon className="size-3.5" /></Button>
            </div>
          )}
        </div>
        {!readOnly && (
          <BlockEditorPopover
            open={panel !== null}
            onOpenChange={(open) => { if (!open) setPanel(null); }}
            label={panel === 'json' ? 'Bibliography data' : 'Import BibTeX'}
            anchor={headerRef}
            className="w-[min(32rem,calc(100vw-1.5rem))]"
          >
            {panel === 'json' && (
              <div className="space-y-2">
                <textarea value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Bibliography data (JSON)" spellCheck={false} autoFocus className="h-64 w-full resize-y rounded-md border border-line bg-background p-2 font-mono text-xs outline-none focus:ring-1 focus:ring-ring" />
                {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPanel(null)}>Cancel</Button>
                  <Button type="button" size="sm" onClick={applyJson}>Apply</Button>
                </div>
              </div>
            )}
            {panel === 'import' && <BibliographyImportPanel entries={entries} onImport={(next) => commit({ entries: next })} />}
          </BlockEditorPopover>
        )}
        {!parsed.success ? (
          <p role="alert" className="text-destructive">Invalid bibliography data. Fix it in the data editor.</p>
        ) : (
          <>
            {!primary && <p role="status" className="mb-2 text-xs text-destructive">Only the first bibliography in the document is rendered.</p>}
            {primary && uncited > 0 && <p role="status" className="mb-2 text-xs text-muted-foreground">{uncited} {uncited === 1 ? 'entry is' : 'entries are'} never cited and will not appear in the PDF.</p>}
            {entries!.length === 0 && editing !== 'new' && <p className="text-muted-foreground">No entries yet. Only cited entries appear in the PDF.</p>}
            <ul className="space-y-1">
              {entries!.map((entry) => {
                const position = order.indexOf(entry.key) + 1;
                return (
                  <li key={entry.key}>
                    {editing === entry.key ? (
                      <BibliographyEntryForm
                        initial={entryToDraft(entry)}
                        otherKeys={new Set([...keys].filter((key) => key !== entry.key))}
                        isNew={false}
                        onSave={(next) => saveEntry(entry.key, next)}
                        onCancel={() => { setEditing(null); setConfirmDelete(null); }}
                        onDelete={() => removeEntry(entry.key)}
                        deleteWarning={confirmDelete === entry.key ? `${entry.key} is cited ${findCitesOf(editor.children, entry.key).length === 1 ? 'once' : `${findCitesOf(editor.children, entry.key).length} times`}. Deleting it turns those citations into [?]. Press Delete again to confirm.` : undefined}
                      />
                    ) : (
                      <div className="group -mx-1.5 flex items-baseline gap-2 rounded-md px-1.5 py-0.5 hover:bg-fill-hover">
                        <span className="w-6 shrink-0 text-xs tabular-nums text-muted-foreground" title={position ? (numeric ? 'Citation number' : 'Cited') : 'Never cited'}>{position && numeric ? position : position ? '•' : '–'}</span>
                        {/* The entry as the chosen style prints it. */}
                        <span className="min-w-0 flex-1">{bibliographyRunsText(formatBibliographyRuns(entry, style as CitationStyle))}</span>
                        <span className="invisible shrink-0 font-mono text-xs text-muted-foreground group-hover:visible pointer-coarse:visible">{entry.key}</span>
                        {!readOnly && <Button {...uiProps} type="button" variant="ghost" size="sm" aria-label={`Edit ${entry.key}`} onClick={() => setEditing(entry.key)} className={`${toolbarButton} opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100`}>Edit</Button>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {editing === 'new' && !readOnly && (
              <div className="mt-2">
                <BibliographyEntryForm initial={entryToDraft({})} otherKeys={keys} isNew onSave={(next) => saveEntry('new', next)} onCancel={() => setEditing(null)} />
              </div>
            )}
          </>
        )}
      </div>
      {props.children}
    </PlateElement>
  );
}
