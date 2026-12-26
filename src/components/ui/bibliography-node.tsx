import * as React from 'react';
import type { PlateElementProps } from 'platejs/react';
import { PlateElement, useEditorRef, useReadOnly } from 'platejs/react';
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, CITATION_STYLES, type BibliographyEntry, type CitationStyle } from '@underleaf/document-core/references';
import { formatBibliography, formatBibliographyRuns, type BibliographyRun } from '@underleaf/document-core/bibliography-format';
import { isNumericCitationStyle } from '@underleaf/document-core/citation-format';
import { BibliographyEntryForm } from '@/components/ui/bibliography-entry-form';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BlockEditorPopover } from './block-editor-popover';
import { BibliographyImportPanel } from '@/components/ui/bibliography-import-panel';
import { BracesIcon, PlusIcon } from '@/components/ui/icons';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useDocumentStore } from '@/editor/document/store';
import { entryToDraft } from '@/editor/features/references/bibliography-fields';
import { findCitesOf, renameCiteKey } from '@/components/editor/reference-transforms';
import { numberingFor } from '@/editor/features/references/numbering';
import { useStructureSelector } from '@/editor/document/structure';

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
  const [title, setTitle] = React.useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<string | null>(null);

  const rawKeys = React.useMemo(() => (Array.isArray(element.entries) ? element.entries.flatMap((entry) => (typeof entry?.key === 'string' ? [entry.key as string] : [])) : []), [element.entries]);
  // Primitives only, so typing elsewhere does not re-render the bibliography.
  const usage = useStructureSelector((children) => {
    const numbering = numberingFor(children, publishing);
    const primary = numbering.index.bibliographyId === element.id;
    return JSON.stringify({ primary, order: numbering.citationOrder, uncited: rawKeys.filter((key) => !numbering.index.citedKeys.has(key)).length, headed: numbering.index.bibliographyHeaded === true });
  }, [publishing, element.id, rawKeys]);
  const { primary, order, uncited, headed } = JSON.parse(usage) as { primary: boolean; order: string[]; uncited: number; headed: boolean };
  // What print shows: the list of cited entries in the style's order, under the title unless a "References" heading stands before it.
  const [showUncited, setShowUncited] = React.useState(false);
  const printed = React.useMemo(() => (primary && entries ? formatBibliography(new Map(entries.map((entry) => [entry.key, entry])), style as CitationStyle, order) : []), [primary, entries, style, order]);
  const printedTitle = parsed.success ? (parsed.data.title === undefined ? (headed ? '' : 'References') : parsed.data.title) : '';
  const showsTitle = printed.length > 0 && printedTitle !== '';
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
  const deleteWarning = (key: string) => {
    const count = findCitesOf(editor.children, key).length;
    return `${key} is cited ${count === 1 ? 'once' : `${count} times`}. Deleting it turns those citations into [?]. Press Delete again to confirm.`;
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
  const editingEntry = editing && editing !== 'new' ? entries?.find((candidate) => candidate.key === editing) : undefined;
  const toggle = (next: 'import' | 'json') => (panel === next ? setPanel(null) : next === 'json' ? openJson() : setPanel('import'));
  const uiProps = { 'data-underleaf-ui': true, 'data-plate-prevent-deselect': true, 'data-plate-prevent-unselect': true } as const;

  const printedNumeric = printed.some((item) => item.label !== undefined);
  const uncitedEntries = showUncited && entries ? entries.filter((entry) => !order.includes(entry.key)) : [];
  const entryRow = (key: string, label: string | undefined, runs: readonly BibliographyRun[], dim = false) => {
    return (
      <li key={key} className={cn('ul-bib-item group relative', dim && 'opacity-45')} title={dim ? 'Never cited: not in the PDF' : undefined}>
        {label !== undefined ? <span className="ul-bib-label">{label}</span> : null}
        <span className="ul-bib-body"><BibliographyRuns runs={runs} /></span>
        {/* The key and Edit float over the entry's end, so they take no room on the page. */}
        {!readOnly && (
          <span {...uiProps} className="absolute top-0 right-0 hidden items-center gap-1 rounded-md bg-(--ul-bg) pl-1 shadow-sm group-hover:flex">
            <span className="font-mono text-xs text-muted-foreground">{key}</span>
            <Button type="button" variant="ghost" size="sm" aria-label={`Edit ${key}`} onClick={() => setEditing(key)} className={toolbarButton}>Edit</Button>
          </span>
        )}
      </li>
    );
  };

  return (
    <PlateElement {...props} className="ul-bibliography relative select-none" attributes={{ ...props.attributes, 'data-plate-open-context-menu': true }}>
      {/* The list reads as the document's reference section, set as print sets it. Its controls float above it on hover or focus, or while a panel is open. */}
      <div className="group/bib" contentEditable={false}>
        <div ref={headerRef} className={cn('flex flex-wrap items-center gap-1.5', showsTitle ? 'ul-bibliography-heading' : 'pointer-events-none absolute inset-x-0 -top-7 z-10 group-hover/bib:pointer-events-auto group-focus-within/bib:pointer-events-auto')}>
          {showsTitle && (readOnly ? (
            <h2 className="ul-bibliography-title mr-auto">{printedTitle}</h2>
          ) : (
            <Input
              {...uiProps}
              aria-label="Bibliography title"
              placeholder="No title"
              value={title ?? printedTitle}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => { if (title !== null && title !== printedTitle) commit({ title }); setTitle(null); }}
              onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
              className="-ml-1.5 mr-auto max-w-64 border-transparent bg-transparent px-1.5 shadow-none hover:bg-fill-hover focus-visible:bg-muted/50 dark:bg-transparent"
            />
          ))}
          {!readOnly && (
            <div {...uiProps} className={cn('ml-auto flex items-center gap-0.5 rounded-full bg-(--ul-bg)', !panel && editing === null && 'opacity-0 transition-opacity duration-150 group-hover/bib:opacity-100 group-focus-within/bib:opacity-100 max-md:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none')}>
              {!primary && <span role="status" className="px-2 text-xs text-destructive">Only the first bibliography in the document is printed.</span>}
              {primary && uncited > 0 && (
                <Button type="button" variant="ghost" size="sm" aria-pressed={showUncited} onClick={() => setShowUncited((shown) => !shown)} className={toolbarButton}>
                  {showUncited ? 'Hide' : 'Show'} {uncited} not cited
                </Button>
              )}
              <Select value={style} onValueChange={(next) => { if (next) commit({ style: next }); }}>
                <SelectTrigger size="sm" aria-label="Citation style" className="h-7 gap-1 bg-transparent px-2 text-xs text-muted-foreground shadow-none hover:bg-muted hover:text-foreground dark:bg-transparent">
                  <SelectValue>{CITATION_STYLE_LABELS[style] ?? style}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end">
                  {CITATION_STYLES.map((value) => <SelectItem key={value} value={value}>{CITATION_STYLE_LABELS[value] ?? value}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button type="button" variant="ghost" size="sm" disabled={!entries} onClick={() => setEditing('new')} className={toolbarButton}><PlusIcon className="size-3.5" />Add entry</Button>
              <Button type="button" variant="ghost" size="sm" aria-pressed={panel === 'import'} onClick={() => toggle('import')} className={toolbarButton}>{panel === 'import' ? 'Close import' : 'Import BibTeX'}</Button>
              <Button type="button" variant="ghost" size="icon" aria-label={panel === 'json' ? 'Close bibliography data' : 'Edit bibliography data'} title="Edit as JSON" aria-pressed={panel === 'json'} onClick={() => toggle('json')} className="size-7 text-muted-foreground hover:bg-muted hover:text-foreground"><BracesIcon className="size-3.5" /></Button>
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
        {!readOnly && (
          <BlockEditorPopover
            open={editing !== null}
            onOpenChange={(open) => { if (!open) { setEditing(null); setConfirmDelete(null); } }}
            label={editing === 'new' ? 'Add reference' : 'Edit reference'}
            anchor={headerRef}
            className="w-[min(34rem,calc(100vw-1.5rem))]"
          >
            {editing !== null && (editing === 'new' || editingEntry) && (
              <BibliographyEntryForm
                key={editing}
                initial={entryToDraft(editing === 'new' ? {} : editingEntry!)}
                otherKeys={editing === 'new' ? keys : new Set([...keys].filter((other) => other !== editing))}
                isNew={editing === 'new'}
                onSave={(next) => saveEntry(editing, next)}
                onCancel={() => { setEditing(null); setConfirmDelete(null); }}
                onDelete={editing === 'new' ? undefined : () => removeEntry(editing)}
                deleteWarning={editing !== 'new' && confirmDelete === editing ? deleteWarning(editing) : undefined}
              />
            )}
          </BlockEditorPopover>
        )}
        {!parsed.success ? (
          <p role="alert" data-underleaf-ui="" className="text-destructive">Invalid bibliography data. Fix it in the data editor.</p>
        ) : (
          <>
            {printed.length === 0 && uncitedEntries.length === 0 && !readOnly && (
              // Print shows nothing until an entry is cited; the editor keeps one line to find the block by.
              <p data-underleaf-ui="" data-ul-hint="" className="text-muted-foreground">{entries!.length === 0 ? 'No references yet. Only cited entries appear in the PDF.' : 'No entry is cited yet, so the PDF shows no reference list.'}</p>
            )}
            {(printed.length > 0 || uncitedEntries.length > 0) && (
              <ol className={printedNumeric || (printed.length === 0 && numeric) ? 'ul-bib ul-bib-numeric' : 'ul-bib ul-bib-hanging'}>
                {printed.map((item) => entryRow(item.key, item.label, item.runs))}
                {uncitedEntries.map((entry) => entryRow(entry.key, numeric ? '–' : undefined, formatBibliographyRuns(entry, style as CitationStyle), true))}
              </ol>
            )}
          </>
        )}
      </div>
      {props.children}
    </PlateElement>
  );
}

/** An entry as print sets it: italics and links kept. */
function BibliographyRuns({ runs }: { runs: readonly BibliographyRun[] }) {
  return <>{runs.map((run, index) => {
    const text = run.italic ? <i>{run.text}</i> : run.text;
    return run.href ? <a key={index} href={run.href} target="_blank" rel="noreferrer">{text}</a> : <span key={index}>{text}</span>;
  })}</>;
}
