'use client';

import * as React from 'react';
import { PlusIcon, TrashIcon } from '@underleaf/document-export/product-icons';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';
import {
  draftFromFrontMatter,
  frontMatterFromDraft,
  isValidEmail,
  isValidOrcid,
  removeAffiliation,
  toggleAffiliation,
  type FrontMatterDraft,
} from './front-matter-form';

interface FrontMatterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

/** Compact editor for `publishing.frontMatter`: title, authors, affiliations, abstract and keywords. */
export function FrontMatterDialog({ open, onOpenChange }: FrontMatterDialogProps) {
  const setPublishing = useDocumentStore((s) => s.setPublishing);
  const [draft, setDraft] = React.useState<FrontMatterDraft>(() => draftFromFrontMatter(useDocumentStore.getState().publishing.frontMatter));

  // Reopening starts from what the document currently holds (agents may have changed it).
  React.useEffect(() => {
    if (open) setDraft(draftFromFrontMatter(useDocumentStore.getState().publishing.frontMatter));
  }, [open]);

  const change = (update: (current: FrontMatterDraft) => FrontMatterDraft) => {
    const next = update(draft);
    setDraft(next);
    const frontMatter = frontMatterFromDraft(next);
    setPublishing((prev) => {
      const { frontMatter: _previous, ...rest } = prev;
      return frontMatter ? { ...rest, frontMatter } : rest;
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl" data-testid="front-matter-dialog">
        <DialogHeader>
          <DialogTitle>Front matter</DialogTitle>
          <DialogDescription>Title block, authors, abstract and keywords printed at the start of the document.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <Field label="Title">
            <Input aria-label="Title" value={draft.title} onChange={(event) => change((d) => ({ ...d, title: event.target.value }))} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Subtitle">
              <Input aria-label="Subtitle" value={draft.subtitle} onChange={(event) => change((d) => ({ ...d, subtitle: event.target.value }))} />
            </Field>
            <Field label="Date">
              <Input aria-label="Date" value={draft.date} placeholder="October 2026" onChange={(event) => change((d) => ({ ...d, date: event.target.value }))} />
            </Field>
          </div>

          <section aria-label="Authors" className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground">Authors</Label>
              <Button
                variant="ghost" size="sm" className="h-7 gap-1 text-xs"
                onClick={() => change((d) => ({ ...d, authors: [...d.authors, { name: '', affiliations: [], email: '', orcid: '', corresponding: false }] }))}
              >
                <PlusIcon className="size-4" /> Add author
              </Button>
            </div>
            {draft.authors.map((author, at) => (
              <div key={at} className="grid gap-2 rounded-lg border border-border p-2" data-testid="front-matter-author">
                <div className="flex gap-2">
                  <Input
                    aria-label={`Author ${at + 1} name`} placeholder="Name" value={author.name}
                    onChange={(event) => change((d) => ({ ...d, authors: d.authors.map((a, i) => i === at ? { ...a, name: event.target.value } : a) }))}
                  />
                  <Button
                    variant="ghost" size="icon-sm" aria-label={`Remove author ${at + 1}`} title="Remove author"
                    onClick={() => change((d) => ({ ...d, authors: d.authors.filter((_, i) => i !== at) }))}
                  >
                    <TrashIcon className="size-4" />
                  </Button>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    aria-label={`Author ${at + 1} e-mail`} placeholder="E-mail" value={author.email} aria-invalid={!isValidEmail(author.email)}
                    onChange={(event) => change((d) => ({ ...d, authors: d.authors.map((a, i) => i === at ? { ...a, email: event.target.value } : a) }))}
                  />
                  <Input
                    aria-label={`Author ${at + 1} ORCID`} placeholder="ORCID 0000-0002-1825-0097" value={author.orcid} aria-invalid={!isValidOrcid(author.orcid)}
                    onChange={(event) => change((d) => ({ ...d, authors: d.authors.map((a, i) => i === at ? { ...a, orcid: event.target.value } : a) }))}
                  />
                </div>
                {!isValidEmail(author.email) && (
                  <p role="alert" className="text-xs text-destructive">E-mail not saved: use an address such as jane@example.org.</p>
                )}
                {!isValidOrcid(author.orcid) && (
                  <p role="alert" className="text-xs text-destructive">ORCID not saved: use an iD such as 0000-0002-1825-0097.</p>
                )}
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {draft.affiliations.map((_, index) => (
                    <Button
                      key={index} size="sm" className="h-6 min-w-6 px-2 text-xs"
                      variant={author.affiliations.includes(index) ? 'default' : 'outline'}
                      aria-pressed={author.affiliations.includes(index)} aria-label={`Author ${at + 1} affiliation ${index + 1}`}
                      onClick={() => change((d) => ({ ...d, authors: d.authors.map((a, i) => i === at ? { ...a, affiliations: toggleAffiliation(a.affiliations, index) } : a) }))}
                    >
                      {index + 1}
                    </Button>
                  ))}
                  <label className="ml-auto flex items-center gap-1.5 text-muted-foreground">
                    <input
                      type="checkbox" checked={author.corresponding}
                      onChange={(event) => change((d) => ({ ...d, authors: d.authors.map((a, i) => i === at ? { ...a, corresponding: event.target.checked } : a) }))}
                    />
                    Corresponding
                  </label>
                </div>
              </div>
            ))}
          </section>

          <section aria-label="Affiliations" className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground">Affiliations</Label>
              <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => change((d) => ({ ...d, affiliations: [...d.affiliations, ''] }))}>
                <PlusIcon className="size-4" /> Add affiliation
              </Button>
            </div>
            {draft.affiliations.map((line, index) => (
              <div key={index} className="flex items-center gap-2">
                <span className="w-4 text-center text-xs text-muted-foreground">{index + 1}</span>
                <Input
                  aria-label={`Affiliation ${index + 1}`} value={line}
                  onChange={(event) => change((d) => ({ ...d, affiliations: d.affiliations.map((value, i) => i === index ? event.target.value : value) }))}
                />
                <Button variant="ghost" size="icon-sm" aria-label={`Remove affiliation ${index + 1}`} title="Remove affiliation" onClick={() => change((d) => removeAffiliation(d, index))}>
                  <TrashIcon className="size-4" />
                </Button>
              </div>
            ))}
          </section>

          <Field label="Abstract">
            <Textarea aria-label="Abstract" rows={4} value={draft.abstract} onChange={(event) => change((d) => ({ ...d, abstract: event.target.value }))} />
          </Field>
          <Field label="Keywords (comma separated)">
            <Input aria-label="Keywords (comma separated)" value={draft.keywords} onChange={(event) => change((d) => ({ ...d, keywords: event.target.value }))} />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
