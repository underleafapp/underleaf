'use client';

import * as React from 'react';
import type { CSSProperties } from 'react';
import { frontMatterHasContent, parseFrontMatter, type FrontMatter } from '@underleaf/document-core/front-matter';
import { createEditKit, keepEditorFocus } from '@/components/ui/edit-in-place';
import { useDocumentStore } from '@/editor/document/store';
import { draftFromFrontMatter, frontMatterFromDraft, type FrontMatterDraft } from './front-matter-form';

const FrontMatterDialog = React.lazy(() => import('./front-matter-dialog').then((module) => ({ default: module.FrontMatterDialog })));

type Draft = Record<string, unknown>;

/** The draft as the form helpers expect it: the edit kit drops empty fields, so they are put back. */
function normalize(draft: Draft): FrontMatterDraft {
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  const authors = Array.isArray(draft.authors) ? draft.authors as Array<Record<string, unknown>> : [];
  return {
    title: text(draft.title),
    subtitle: text(draft.subtitle),
    date: text(draft.date),
    abstract: text(draft.abstract),
    keywords: text(draft.keywords),
    affiliations: Array.isArray(draft.affiliations) ? draft.affiliations.map(text) : [],
    authors: authors.map((author) => ({
      name: text(author?.name),
      affiliations: Array.isArray(author?.affiliations) ? author.affiliations as number[] : [],
      email: text(author?.email),
      orcid: text(author?.orcid),
      corresponding: author?.corresponding === true,
    })),
  };
}

const same = (a: FrontMatter | undefined, b: FrontMatter | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The title block (title, subtitle, authors, affiliations, date, abstract,
 * keywords) as a block on the page, edited where it prints. It is stored in
 * `publishing.frontMatter`, so agents, the cover page and every export read it
 * as before. Blank rows stay on the page while they are being filled in and
 * are dropped from what is saved; Backspace in an empty author or affiliation
 * removes it. Author details (affiliation marks, e-mail, ORCID) are in Details….
 */
export function TitleBlockSheet({ editable, afterCover = false, onMoveIntoCover, style, staticHtml }: {
  editable: boolean;
  /** The older cover setting is on and shows the title, authors and date, so only the abstract and keywords are here. */
  afterCover?: boolean;
  /** Given when the document has a cover block too (an agent or a paste wrote both): the toolbar offers to move the title block into it. */
  onMoveIntoCover?: () => void;
  style: CSSProperties;
  staticHtml: string;
}) {
  const raw = useDocumentStore((s) => s.publishing.frontMatter);
  const stored = React.useMemo(() => parseFrontMatter(raw), [raw]);
  const setPublishing = useDocumentStore((s) => s.setPublishing);
  const [draft, setDraft] = React.useState<Draft>(() => ({ ...draftFromFrontMatter(stored) }));
  const draftRef = React.useRef(draft);
  draftRef.current = draft;
  const [detailsOpen, setDetailsOpen] = React.useState(false);

  // A change from elsewhere (an agent, the Details dialog) replaces the draft; our own saves match it.
  React.useEffect(() => {
    if (!same(frontMatterFromDraft(normalize(draftRef.current)), stored)) setDraft({ ...draftFromFrontMatter(stored) });
  }, [stored]);

  if (!editable) {
    return staticHtml ? <div contentEditable={false} style={style} dangerouslySetInnerHTML={{ __html: staticHtml }} /> : null;
  }

  const kit = createEditKit({
    id: 'title-block',
    readOnly: false,
    read: () => draftRef.current,
    write: (key, value) => {
      const next = { ...draftRef.current, [key]: value };
      if (value === undefined) delete next[key];
      draftRef.current = next;
      setDraft(next);
      const frontMatter = frontMatterFromDraft(normalize(next));
      setPublishing((prev) => {
        const publishing = { ...prev } as Record<string, unknown>;
        if (frontMatter) publishing.frontMatter = frontMatter;
        else delete publishing.frontMatter;
        return publishing as typeof prev;
      });
    },
  });

  const d = normalize(draft);
  const authors = d.authors;
  const affiliations = d.affiliations;
  const contacts = authors.filter((author) => author.name.trim() && (author.email.trim() || author.orcid.trim()));
  const abstractShown = d.abstract.trim() !== '';
  const keywordsShown = d.keywords.trim() !== '';

  return (
    <div className="group/front relative" style={style} data-entry-kind="title-block">
      <header className="ul-front" contentEditable={false}>
        {!afterCover && <div style={{ textAlign: 'center' }}>
          <h1 className="ul-front-title">{kit.text(['title'], d.title, { placeholder: 'Title' })}</h1>
          <div className="ul-front-subtitle" data-empty-part={d.subtitle.trim() ? undefined : ''}>{kit.text(['subtitle'], d.subtitle, { placeholder: 'Subtitle' })}</div>
          <div className="ul-front-authors">
            {authors.map((author, index) => {
              const marks = [
                ...author.affiliations.filter((at) => at < affiliations.length).map((at) => String(at + 1)),
                ...(author.corresponding ? ['*'] : []),
              ];
              return (
                <React.Fragment key={index}>
                  {index > 0 && <span style={{ display: 'inline-block', width: '1.2em' }} />}
                  <span className="ul-front-author">
                    {kit.text(['authors', index, 'name'], author.name, {
                      placeholder: 'Author',
                      onEnter: () => kit.insert(['authors'], index + 1, { name: '' }, ['authors', index + 1, 'name']),
                      onEmptyBackspace: () => kit.removeAt(['authors', index]),
                    })}
                    {marks.length > 0 && <sup>{marks.join(',')}</sup>}
                  </span>
                </React.Fragment>
              );
            })}
            {' '}{kit.add(['authors'], { name: '' }, 'Author')}
          </div>
          <div className="ul-front-affiliations" data-empty-part={affiliations.length > 0 ? undefined : ''}>
            {affiliations.map((line, index) => (
              <div key={index}>
                <sup>{index + 1}</sup>
                {kit.text(['affiliations', index], line, {
                  placeholder: 'Department, institution, city',
                  onEnter: () => kit.insert(['affiliations'], index + 1, '', ['affiliations', index + 1]),
                  onEmptyBackspace: () => kit.removeAt(['affiliations', index]),
                })}
              </div>
            ))}
            {kit.add(['affiliations'], '', 'Affiliation')}
          </div>
          {contacts.length > 0 && (
            <div className="ul-front-contact">
              {contacts.map((author, index) => (
                <div key={index}>
                  {author.corresponding ? '*' : ''}{author.name}: {author.email}{author.email && author.orcid ? ', ' : ''}
                  {/* As print sets it: the ORCID iD links to its record. */}
                  {author.orcid && <>ORCID <a href={`https://orcid.org/${encodeURIComponent(author.orcid)}`} target="_blank" rel="noreferrer">{author.orcid}</a></>}
                </div>
              ))}
            </div>
          )}
          <div className="ul-front-date" data-empty-part={d.date.trim() ? undefined : ''}>{kit.text(['date'], d.date, { placeholder: 'Date' })}</div>
        </div>}
        <div className="ul-front-abstract" data-empty-part={abstractShown ? undefined : ''}>
          <p><span className="ul-front-abstract-label">Abstract.</span> {kit.text(['abstract'], d.abstract, { placeholder: 'A short summary of the work', multiline: true })}</p>
        </div>
        <div className="ul-front-keywords" data-empty-part={keywordsShown ? undefined : ''}>
          <strong>Keywords:</strong> {kit.text(['keywords'], d.keywords, { placeholder: 'comma, separated, keywords' })}
        </div>
      </header>
      <div
        data-underleaf-ui
        data-plate-prevent-deselect
        className="native-toolbar absolute top-2 right-3 z-10 flex items-center gap-0.5 pointer-events-none opacity-0 transition-opacity group-hover/front:pointer-events-auto group-hover/front:opacity-100 group-focus-within/front:pointer-events-auto group-focus-within/front:opacity-100"
      >
        <span className="px-1.5 text-muted-foreground">Title block</span>
        <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />
        <button type="button" onClick={() => setDetailsOpen(true)}>Details…</button>
        {onMoveIntoCover && (
          <button type="button" title="A document opens with a cover or a title block, not both" onMouseDown={keepEditorFocus} onClick={onMoveIntoCover}>
            Move into cover
          </button>
        )}
        <button
          type="button"
          className="text-destructive!"
          onMouseDown={keepEditorFocus}
          onClick={() => setPublishing((prev) => {
            const publishing = { ...prev } as Record<string, unknown>;
            // Under a cover only the abstract and keywords are shown here; the rest still fills the cover.
            const kept = afterCover && stored ? frontMatterFromDraft({ ...normalize({ ...draftFromFrontMatter(stored) }), abstract: '', keywords: '' }) : undefined;
            if (kept) publishing.frontMatter = kept;
            else delete publishing.frontMatter;
            return publishing as typeof prev;
          })}
        >
          Remove
        </button>
      </div>
      {detailsOpen && (
        <React.Suspense fallback={null}>
          <FrontMatterDialog open={detailsOpen} onOpenChange={setDetailsOpen} />
        </React.Suspense>
      )}
    </div>
  );
}

/** Whether the document shows a title block: it has one when its front matter has anything to print. */
export function hasTitleBlock(frontMatter: unknown): boolean {
  return frontMatterHasContent(parseFrontMatter(frontMatter));
}
