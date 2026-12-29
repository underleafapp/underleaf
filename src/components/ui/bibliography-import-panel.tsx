import * as React from 'react';
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, type BibliographyEntry } from '@underleaf/document-core/references';
import { Button } from '@/components/ui/button';
import { parseBibtex } from '@/lib/markdown-parse';

/** Paste BibTeX; entries merge into the bibliography with the importer's diagnostics shown. */
export function BibliographyImportPanel({ entries, onImport }: {
  entries: readonly BibliographyEntry[] | undefined;
  onImport: (entries: BibliographyEntry[]) => void;
}) {
  const [bibtex, setBibtex] = React.useState('');
  const [replaceExisting, setReplaceExisting] = React.useState(false);
  const [importing, setImporting] = React.useState(false);
  const [report, setReport] = React.useState<{ summary: string; lines: string[] } | null>(null);

  const run = async () => {
    // Merging into unreadable data would replace the existing entries with only the imported ones.
    if (!entries) {
      setReport({ summary: 'The existing bibliography data is invalid. Fix it in the data editor before importing.', lines: [] });
      return;
    }
    setImporting(true);
    try {
      const result = await parseBibtex({ source: bibtex, existing: entries as unknown[], replaceExisting });
      const merge = result.merged!;
      const lines = result.diagnostics.map((diagnostic) => `${diagnostic.severity === 'error' ? 'Error' : 'Warning'}${diagnostic.key ? ` (${diagnostic.key})` : ''}: ${diagnostic.message}`);
      lines.push(...merge.skipped.map((key) => `Warning (${key}): kept the existing entry; tick "Replace existing" to overwrite.`));
      if (result.entries.length === 0 || merge.added.length + merge.replaced.length === 0 || !BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse({ entries: merge.entries }).success) {
        setReport({ summary: result.entries.length === 0 ? 'No importable entries found.' : merge.added.length + merge.replaced.length === 0 ? 'Every imported key already exists; nothing changed.' : 'The merged bibliography is invalid or too large.', lines });
        return;
      }
      onImport(merge.entries as BibliographyEntry[]);
      setReport({ summary: `Imported ${merge.added.length} new and ${merge.replaced.length} replaced; ${merge.skipped.length} kept as-is.`, lines });
      setBibtex('');
    } catch (error) {
      setReport({ summary: 'Could not import BibTeX.', lines: [error instanceof Error ? error.message : String(error)] });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-2">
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
        <Button type="button" size="sm" disabled={!bibtex.trim() || importing} onClick={() => void run()}>Import</Button>
      </div>
    </div>
  );
}
