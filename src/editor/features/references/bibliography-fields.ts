import { BIBLIOGRAPHY_ENTRY_SCHEMA, type BibliographyEntry } from '@underleaf/document-core/references'

/** Form model for one bibliography entry: every field is edited as text. */
export type EntryDraft = Record<string, string>

export interface FieldSpec {
  name: string
  label: string
  /** One value per line; the schema stores a list. */
  list?: boolean
  numeric?: boolean
  placeholder?: string
}

export const ENTRY_TYPE_LABELS: Record<BibliographyEntry['type'], string> = {
  article: 'Journal article',
  inproceedings: 'Conference paper',
  book: 'Book',
  chapter: 'Book chapter',
  thesis: 'Thesis',
  report: 'Report',
  web: 'Web page',
  misc: 'Other',
};

export const PRIMARY_FIELDS: readonly FieldSpec[] = [
  { name: 'key', label: 'Key', placeholder: 'smith2020' },
  { name: 'title', label: 'Title' },
  { name: 'authors', label: 'Authors', list: true, placeholder: 'Family, Given (one per line)' },
  { name: 'year', label: 'Year', numeric: true, placeholder: '2020' },
];

export const DETAIL_FIELDS: readonly FieldSpec[] = [
  { name: 'venue', label: 'Journal / venue' },
  { name: 'volume', label: 'Volume' },
  { name: 'issue', label: 'Issue' },
  { name: 'pages', label: 'Pages', placeholder: '12-19' },
  { name: 'publisher', label: 'Publisher' },
  { name: 'institution', label: 'Institution' },
  { name: 'editors', label: 'Editors', list: true, placeholder: 'Family, Given (one per line)' },
  { name: 'edition', label: 'Edition' },
  { name: 'month', label: 'Month', numeric: true, placeholder: '1-12' },
  { name: 'doi', label: 'DOI', placeholder: '10.1145/3290605.3300233' },
  { name: 'url', label: 'URL', placeholder: 'https://' },
  { name: 'accessed', label: 'Accessed', placeholder: 'YYYY-MM-DD' },
  { name: 'note', label: 'Note' },
];

const ALL_FIELDS = [...PRIMARY_FIELDS, ...DETAIL_FIELDS];

export function entryToDraft(entry: Partial<BibliographyEntry> & Record<string, unknown>): EntryDraft {
  const draft: EntryDraft = { type: entry.type ?? 'article' };
  for (const field of ALL_FIELDS) {
    const value = entry[field.name];
    draft[field.name] = Array.isArray(value) ? value.join('\n') : value === undefined || value === null ? '' : String(value);
  }
  return draft;
}

export type DraftResult =
  | { ok: true; entry: BibliographyEntry }
  | { ok: false; errors: Record<string, string> }

const NUMBER_MESSAGES: Record<string, string> = { year: 'Use a four-digit year', month: 'Use a month from 1 to 12' };

/**
 * Validate a draft against the same schema agents write through. `otherKeys`
 * are the keys of the other entries (keys must be unique).
 */
export function draftToEntry(draft: EntryDraft, otherKeys: ReadonlySet<string>): DraftResult {
  const candidate: Record<string, unknown> = { type: draft.type };
  const errors: Record<string, string> = {};
  for (const field of ALL_FIELDS) {
    const raw = (draft[field.name] ?? '').trim();
    if (!raw) continue;
    if (field.list) {
      candidate[field.name] = raw.split('\n').map((line) => line.trim()).filter(Boolean);
    } else if (field.numeric) {
      const value = Number(raw);
      if (!/^\d+$/.test(raw)) errors[field.name] = NUMBER_MESSAGES[field.name] ?? 'Use a number';
      else candidate[field.name] = value;
    } else {
      candidate[field.name] = raw;
    }
  }
  if (!candidate.key) errors.key = 'Required';
  if (!candidate.title) errors.title = 'Required';
  const parsed = BIBLIOGRAPHY_ENTRY_SCHEMA.safeParse(candidate);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? 'key');
      errors[field] ??= field === 'year' || field === 'month' ? NUMBER_MESSAGES[field] : issue.message;
    }
  }
  if (typeof candidate.key === 'string' && otherKeys.has(candidate.key)) errors.key = 'Another entry already uses this key';
  return Object.keys(errors).length === 0 && parsed.success ? { ok: true, entry: parsed.data } : { ok: false, errors };
}

/** Citation key suggestion: first author's family name + year, made unique. */
export function suggestKey(draft: EntryDraft, taken: ReadonlySet<string>): string {
  const family = (draft.authors ?? '').split('\n')[0]?.split(',')[0]?.trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'ref';
  const base = `${family}${/^\d{4}$/.test((draft.year ?? '').trim()) ? draft.year.trim() : ''}`;
  let key = base;
  for (let suffix = 2; taken.has(key); suffix += 1) key = `${base}${suffix}`;
  return key;
}

/** One-line summary for the entry list. */
export function summarizeEntry(entry: BibliographyEntry): { who: string; year: string } {
  const names = (entry.authors?.length ? entry.authors : entry.editors ?? []).map((name) => name.split(',')[0].trim());
  const who = names.length === 0 ? '' : names.length > 2 ? `${names[0]} et al.` : names.join(' & ');
  return { who, year: entry.year === undefined ? '' : String(entry.year) };
}
