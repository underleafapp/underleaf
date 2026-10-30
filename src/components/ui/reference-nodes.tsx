'use client';

import * as React from 'react';
import type { PlateElementProps } from 'platejs/react';
import { PlateElement, useEditorRef, useReadOnly } from 'platejs/react';
import { mergeBibliographyEntries, parseBibtex } from '@underleaf/document-core/bibtex';
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, REFERENCE_TARGET_KINDS } from '@underleaf/document-core/references';
import { formatBibliographyEntry } from '@underleaf/document-export/reference-elements-static';
import { BracesIcon } from '@/components/ui/icons';
import { Button } from '@/components/ui/plate/button';
import { cn } from '@/lib/utils';

type NodeRecord = Record<string, unknown>;

function findNode(nodes: readonly unknown[], predicate: (node: NodeRecord) => boolean): NodeRecord | undefined {
  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue;
    const record = node as NodeRecord;
    if (predicate(record)) return record;
    if (Array.isArray(record.children)) {
      const found = findNode(record.children, predicate);
      if (found) return found;
    }
  }
  return undefined;
}

function plainText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const record = node as NodeRecord;
  if (typeof record.text === 'string') return record.text;
  return Array.isArray(record.children) ? record.children.map(plainText).join('') : '';
}

const KIND_LABELS = { heading: 'Section', equation: 'Equation', figure: 'Figure', table: 'Table' } as const;

const chipClass = 'mx-px inline-block rounded-sm px-1 text-[0.92em] align-baseline';

/** Shows what a ref points at; numbers are assigned in the PDF. */
export function RefElement(props: PlateElementProps) {
  const editor = useEditorRef();
  const element = props.element as NodeRecord;
  const target = typeof element.target === 'string' ? element.target : '';
  const node = target ? findNode(editor.children, (candidate) => candidate.id === target) : undefined;
  const kind = node && typeof node.type === 'string' ? REFERENCE_TARGET_KINDS[node.type] : undefined;
  const detail = node
    ? (kind === 'heading' ? plainText(node) : typeof node.caption === 'string' ? node.caption : '').trim()
    : '';
  const label = kind ? `${KIND_LABELS[kind]}${detail ? `: ${detail.slice(0, 40)}` : ''}` : 'Broken reference';
  return (
    <PlateElement {...props} as="span" className="inline-block" attributes={{ ...props.attributes, contentEditable: false }}>
      <span
        contentEditable={false}
        title={kind ? `Reference to ${label}` : `No referenceable node with ID ${target || '(none)'}`}
        className={cn(chipClass, kind ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300' : 'bg-destructive/10 text-destructive')}
      >
        {kind ? `→ ${label}` : '??'}
      </span>
      {props.children}
    </PlateElement>
  );
}

export function CiteElement(props: PlateElementProps) {
  const editor = useEditorRef();
  const element = props.element as NodeRecord;
  const keys = Array.isArray(element.keys) ? element.keys.filter((key): key is string => typeof key === 'string') : [];
  const bibliography = findNode(editor.children, (candidate) => candidate.type === 'bibliography');
  const parsed = bibliography ? BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(bibliography) : undefined;
  const known = new Set(parsed?.success ? parsed.data.entries.map((entry) => entry.key) : []);
  const missing = keys.filter((key) => !known.has(key));
  const locator = typeof element.locator === 'string' ? `, ${element.locator}` : '';
  return (
    <PlateElement {...props} as="span" className="inline-block" attributes={{ ...props.attributes, contentEditable: false }}>
      <span
        contentEditable={false}
        title={missing.length ? `Not in the bibliography: ${missing.join(', ')}` : 'Citation'}
        className={cn(chipClass, missing.length ? 'bg-destructive/10 text-destructive' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300')}
      >
        [{keys.join(', ') || '?'}{locator}]
      </span>
      {props.children}
    </PlateElement>
  );
}

const DATA_KEYS = ['title', 'style', 'entries'] as const;

/** The bibliography is edited as data, validated by the same schema agents use. */
export function BibliographyElement(props: PlateElementProps) {
  const editor = useEditorRef();
  const readOnly = useReadOnly();
  const element = props.element as NodeRecord;
  const [draft, setDraft] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [bibtex, setBibtex] = React.useState<string | null>(null);
  const [replaceExisting, setReplaceExisting] = React.useState(false);
  const [report, setReport] = React.useState<{ summary: string; lines: string[] } | null>(null);
  const parsed = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(element);
  const title = parsed.success ? parsed.data.title ?? 'References' : 'References';

  const importBibtex = () => {
    // Merging into unreadable data would replace the existing entries with only the imported ones.
    if (!parsed.success) {
      setReport({ summary: 'The existing bibliography data is invalid. Fix it in the data editor before importing.', lines: [] });
      return;
    }
    const result = parseBibtex(bibtex ?? '');
    const lines = result.diagnostics.map((diagnostic) => `${diagnostic.severity === 'error' ? 'Error' : 'Warning'}${diagnostic.key ? ` (${diagnostic.key})` : ''}: ${diagnostic.message}`);
    const merge = mergeBibliographyEntries(parsed.data.entries, result.entries, replaceExisting ? 'replace' : 'skip');
    lines.push(...merge.skipped.map((key) => `Warning (${key}): kept the existing entry; tick "Replace existing" to overwrite.`));
    const path = editor.api.findPath(props.element);
    if (!path || result.entries.length === 0 || merge.added.length + merge.replaced.length === 0 || !BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse({ entries: merge.entries }).success) {
      setReport({ summary: result.entries.length === 0 ? 'No importable entries found.' : merge.added.length + merge.replaced.length === 0 ? 'Every imported key already exists; nothing changed.' : 'The merged bibliography is invalid or too large.', lines });
      return;
    }
    editor.tf.setNodes({ entries: merge.entries }, { at: path });
    setReport({ summary: `Imported ${merge.added.length} new and ${merge.replaced.length} replaced; ${merge.skipped.length} kept as-is.`, lines });
    setBibtex('');
  };

  const open = () => {
    setDraft(JSON.stringify(Object.fromEntries(DATA_KEYS.flatMap((key) => element[key] === undefined ? [] : [[key, element[key]]])), null, 2));
    setError(null);
  };
  const apply = () => {
    if (draft === null) return;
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
    setDraft(null);
  };

  return (
    <PlateElement {...props} className="my-4 select-none" attributes={{ ...props.attributes, contentEditable: false, 'data-plate-open-context-menu': true }}>
      <div className="group relative rounded-xl border border-border/80 bg-card p-4 text-sm shadow-xs" contentEditable={false}>
        {!readOnly && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-underleaf-ui
            data-plate-prevent-deselect
            data-plate-prevent-unselect
            onClick={() => { setBibtex(bibtex === null ? '' : null); setReport(null); }}
            className="absolute right-11 top-2 z-10 h-7 rounded-md bg-background/85 px-2 text-xs text-muted-foreground opacity-0 backdrop-blur-sm group-hover:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100"
          >
            {bibtex === null ? 'Import BibTeX' : 'Close import'}
          </Button>
        )}
        {!readOnly && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={draft === null ? 'Edit bibliography data' : 'Close bibliography data'}
            title={draft === null ? 'Edit bibliography data' : 'Close bibliography data'}
            data-underleaf-ui
            data-plate-prevent-deselect
            data-plate-prevent-unselect
            onClick={() => (draft === null ? open() : setDraft(null))}
            className="absolute right-2 top-2 z-10 size-7 rounded-md bg-background/85 text-muted-foreground opacity-0 backdrop-blur-sm group-hover:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100"
          >
            <BracesIcon className="size-4" />
          </Button>
        )}
        {draft !== null && !readOnly && (
          <div className="mb-3 space-y-2">
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-label="Bibliography data (JSON)"
              spellCheck={false}
              className="h-64 w-full resize-y rounded-md border border-border bg-background p-2 font-mono text-xs outline-none focus:ring-1 focus:ring-ring"
            />
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(null)}>Cancel</Button>
              <Button type="button" size="sm" onClick={apply}>Apply</Button>
            </div>
          </div>
        )}
        {bibtex !== null && !readOnly && (
          <div className="mb-3 space-y-2">
            <textarea
              value={bibtex}
              onChange={(event) => setBibtex(event.target.value)}
              aria-label="BibTeX to import"
              placeholder="Paste BibTeX entries (@article{…}) to merge into this bibliography"
              spellCheck={false}
              className="h-40 w-full resize-y rounded-md border border-border bg-background p-2 font-mono text-xs outline-none focus:ring-1 focus:ring-ring"
            />
            {report && (
              <div role="status" className="space-y-1 text-xs">
                <p className="font-medium">{report.summary}</p>
                {report.lines.length > 0 && (
                  <ul className="max-h-32 space-y-0.5 overflow-auto text-muted-foreground">
                    {report.lines.slice(0, 50).map((line, index) => <li key={index}>{line}</li>)}
                    {report.lines.length > 50 && <li>…and {report.lines.length - 50} more.</li>}
                  </ul>
                )}
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input type="checkbox" checked={replaceExisting} onChange={(event) => setReplaceExisting(event.target.checked)} />
                Replace existing keys
              </label>
              <Button type="button" size="sm" disabled={!bibtex.trim()} onClick={importBibtex}>Import</Button>
            </div>
          </div>
        )}
        {title && <p className="mb-2 font-semibold">{title}</p>}
        {parsed.success ? (
          parsed.data.entries.length ? (
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              {parsed.data.entries.map((entry) => (
                <li key={entry.key}><span className="font-mono text-xs text-foreground/70">{entry.key}</span> {formatBibliographyEntry(entry)}</li>
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground">No entries yet. Only cited entries appear in the PDF.</p>
          )
        ) : (
          <p role="alert" className="text-destructive">Invalid bibliography data.</p>
        )}
      </div>
      {props.children}
    </PlateElement>
  );
}
