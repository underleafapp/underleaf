import { useEffect, useState } from 'react';
import { CaretLeftIcon, CaretRightIcon } from '@underleaf/document-export/product-icons';

import { IconButton } from '@/components/ui/icon-button';
import { Spinner } from '@/components/ui/spinner';
import { pdfPage } from '@/editor/export/print/print-document';
import type { ExportJobFormat } from '@/editor/export/export-job';
import type { RenderedPdf } from '@/lib/desktop-app';
import { cn } from '@/lib/utils';

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** The PDF's pages, one at a time, as they will print. */
export function PdfPages({ rendered, loading }: { rendered: RenderedPdf | null; loading: boolean }) {
  const [page, setPage] = useState(1);
  const token = rendered?.token;
  const count = rendered?.pageCount ?? 0;
  const shown = Math.min(page, Math.max(1, count));
  const [pictures, setPictures] = useState<{ token?: string; pages: Record<number, string> }>({ pages: {} });
  const pages = pictures.token === token ? pictures.pages : {};
  const picture = shown === 1 ? rendered?.preview : pages[shown];
  // A PDF made by another program than this window's app (a page served to a browser) has a picture of page 1 only.
  const [onlyFirst, setOnlyFirst] = useState(false);

  useEffect(() => {
    if (!token) return;
    let stale = false;
    // This page, and the next one before it is asked for.
    void (async () => {
      for (const wanted of [shown, shown + 1]) {
        if (stale || wanted < 2 || wanted > count || pages[wanted]) continue;
        const url = await pdfPage(token, wanted).catch(() => undefined);
        if (stale) return;
        if (!url) { setOnlyFirst(true); return; }
        setPictures((current) => ({ token, pages: { ...(current.token === token ? current.pages : {}), [wanted]: url } }));
      }
    })();
    return () => { stale = true; };
    // Not `pages`: it only grows, and only here.
  }, [token, shown, count]);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col items-center gap-2 p-4 pb-3"
      onKeyDown={(event) => {
        if (onlyFirst) return;
        if (event.key === 'ArrowRight' || event.key === 'PageDown') setPage(Math.min(count, shown + 1));
        else if (event.key === 'ArrowLeft' || event.key === 'PageUp') setPage(Math.max(1, shown - 1));
        else return;
        event.preventDefault();
      }}
    >
      <div className="relative flex min-h-0 w-full flex-1 items-center justify-center">
        {picture && <img src={picture} alt={`Page ${shown}`} className={cn('max-h-full max-w-full rounded-sm shadow-page transition-opacity', loading && 'opacity-50')} />}
        {(loading || !picture) && <Spinner className="absolute" aria-label="Preparing the pages" />}
      </div>
      <div className="flex h-7 items-center gap-1 text-xs text-muted-foreground">
        {rendered && !onlyFirst && count > 1 && (
          <IconButton size="xs" aria-label="Previous page" disabled={shown <= 1} onClick={() => setPage(shown - 1)}><CaretLeftIcon className="size-3.5" /></IconButton>
        )}
        {rendered && (
          <span aria-live="polite" className="min-w-24 text-center tabular-nums" title={`About ${formatSize(rendered.byteLength)}`}>
            Page {shown} of {count}
          </span>
        )}
        {rendered && !onlyFirst && count > 1 && (
          <IconButton size="xs" aria-label="Next page" disabled={shown >= count} onClick={() => setPage(shown + 1)}><CaretRightIcon className="size-3.5" /></IconButton>
        )}
      </div>
    </div>
  );
}

const NOTES: Record<ExportJobFormat, { about: string; keeps: string[]; loses: string[] }> = {
  docx: {
    about: 'Opens and edits in Microsoft Word, Pages and Google Docs.',
    keeps: ['Headings, lists, tables, links and pictures', 'The body font, paper size and margins', 'Page breaks you added'],
    loses: ['Charts and diagrams become pictures', 'Equations become LaTeX text', 'Headers, footers and the watermark'],
  },
  markdown: {
    about: 'Text and structure, for agents and Markdown editors.',
    keeps: ['Headings, lists, tables, links and equations', 'Citations and references', 'Charts and diagrams, as their data', 'Pictures, inside the file'],
    loses: ['Fonts, colors and page layout'],
  },
  html: {
    about: 'A self-contained web page that opens offline in any browser and prints cleanly.',
    keeps: ['Theme, colors, typography and embedded fonts', 'Cover page, title block and table of contents', 'Headings, lists, tables, callouts, links and equations', 'Charts, plots, Mermaid diagrams, terminal blocks and pictures'],
    loses: ['Running headers and footers on screen (included when printing)'],
  },
  text: {
    about: 'Only the words.',
    keeps: ['The text, in order'],
    loses: ['All formatting', 'Pictures, charts and diagrams'],
  },
  underleaf: {
    about: 'Everything in this document. Open it again with Import, here or on another computer.',
    keeps: ['The whole document, as you see it', 'Pictures stored with it'],
    loses: ['Earlier versions'],
  },
};

/** What a format other than PDF keeps of the document, and what it leaves behind. */
export function ExportNotes({ id, format }: { id: string; format: ExportJobFormat }) {
  const { about, keeps, loses } = NOTES[format];
  return (
    <div id={id} className="flex flex-col gap-5 overflow-y-auto p-6 text-ui">
      <p>{about}</p>
      <NoteList title="Keeps" notes={keeps} />
      <NoteList title={format === 'docx' ? 'Changes or loses' : 'Leaves out'} notes={loses} />
    </div>
  );
}

function NoteList({ title, notes }: { title: string; notes: string[] }) {
  return (
    <section>
      <h3 className="mb-1.5 font-semibold">{title}</h3>
      <ul className="flex list-disc flex-col gap-1 pl-4 text-muted-foreground">
        {notes.map((note) => <li key={note}>{note}</li>)}
      </ul>
    </section>
  );
}
