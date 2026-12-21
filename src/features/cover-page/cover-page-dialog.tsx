'use client';

import * as React from 'react';
import { ImageIcon, PlusIcon, TrashIcon } from '@underleaf/document-export/product-icons';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Segmented } from '@/components/ui/segmented';
import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';
import { readCoverPage, type CoverPageForm } from './cover-page-form';
import { coverLogoFromFile, pickCoverLogoFile } from './cover-logo';

interface CoverPageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const LAYOUTS = [
  { value: 'centered', label: 'Centered' },
  { value: 'minimal', label: 'Minimal' },
  { value: 'academic', label: 'Academic' },
] as const;

const FIELDS = [
  { key: 'subject', label: 'Subject' },
  { key: 'date', label: 'Date' },
  { key: 'college', label: 'University or organization' },
  { key: 'registrationNumber', label: 'Registration or ID number' },
] as const;

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <Label className="text-xs text-muted-foreground">{label}</Label>
      {children}
    </div>
  );
}

/**
 * Editor for `publishing.coverPage`: a full first page before the body. Empty
 * fields fall back to the title block, so the cover only needs what differs.
 */
export function CoverPageDialog({ open, onOpenChange }: CoverPageDialogProps) {
  const setPublishing = useDocumentStore((s) => s.setPublishing);
  const documentTitle = useDocumentStore((s) => s.title);
  const [cover, setCover] = React.useState<CoverPageForm>(() => readCoverPage(useDocumentStore.getState().publishing.coverPage));

  // Reopening starts from what the document currently holds (agents may have changed it).
  React.useEffect(() => {
    if (open) setCover(readCoverPage(useDocumentStore.getState().publishing.coverPage));
  }, [open]);

  const change = (patch: Partial<CoverPageForm>) => {
    const next = { ...cover, ...patch };
    if (!next.logo) delete next.logo;
    setCover(next);
    setPublishing((prev) => {
      const coverPage: Record<string, unknown> = { ...prev.coverPage, ...next };
      if (!next.logo) delete coverPage.logo;
      return { ...prev, coverPage };
    });
  };

  const chooseLogo = async () => {
    const file = await pickCoverLogoFile();
    if (!file) return;
    try {
      change({ logo: await coverLogoFromFile(file) });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'That image could not be used as a logo.');
    }
  };

  const updateLine = (index: number, field: 'label' | 'value', value: string) =>
    change({ lines: cover.lines.map((line, at) => at === index ? { ...line, [field]: value } : line) });

  const remove = () => {
    change({ enabled: false });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg" data-testid="cover-page-dialog">
        <DialogHeader>
          <DialogTitle>Cover page</DialogTitle>
          <DialogDescription>A full first page before the document. Empty fields use the title block.</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <Field label="Layout">
            <Segmented label="Cover layout" value={cover.variant} options={LAYOUTS} onChange={(variant) => change({ variant })} />
          </Field>
          <Field label="Logo">
            <div className="flex items-center gap-2">
              {cover.logo
                ? <img src={cover.logo} alt="Cover logo" className="h-10 max-w-32 rounded-sm border border-line object-contain p-1" />
                : <span className="text-xs text-muted-foreground">No logo</span>}
              <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => void chooseLogo()}>
                <ImageIcon className="size-4" /> {cover.logo ? 'Replace' : 'Choose image'}
              </Button>
              {cover.logo && (
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => change({ logo: undefined })}>Remove</Button>
              )}
            </div>
          </Field>
          <Field label="Title">
            <Input aria-label="Cover title" placeholder={documentTitle || 'Document title'} value={cover.title} onChange={(event) => change({ title: event.target.value })} />
          </Field>
          <Field label="Author">
            <Input aria-label="Cover author" value={cover.author} onChange={(event) => change({ author: event.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            {FIELDS.map(({ key, label }) => (
              <Field key={key} label={label}>
                <Input aria-label={label} value={cover[key]} onChange={(event) => change({ [key]: event.target.value } as Partial<CoverPageForm>)} />
              </Field>
            ))}
          </div>

          <section aria-label="Additional details" className="grid gap-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-muted-foreground">Additional details</Label>
              <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => change({ lines: [...cover.lines, { label: '', value: '' }] })}>
                <PlusIcon className="size-4" /> Add line
              </Button>
            </div>
            {cover.lines.map((line, index) => (
              <div key={index} className="grid grid-cols-[0.8fr_1.2fr_auto] items-center gap-2">
                <Input aria-label={`Detail ${index + 1} label`} placeholder="Label" value={line.label} onChange={(event) => updateLine(index, 'label', event.target.value)} />
                <Input aria-label={`Detail ${index + 1} value`} placeholder="Value" value={line.value} onChange={(event) => updateLine(index, 'value', event.target.value)} />
                <Button
                  variant="ghost" size="icon-sm" aria-label={`Remove detail ${index + 1}`} title="Remove detail"
                  onClick={() => change({ lines: cover.lines.filter((_, at) => at !== index) })}
                >
                  <TrashIcon className="size-4" />
                </Button>
              </div>
            ))}
          </section>
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" className="text-destructive" onClick={remove}>Remove cover page</Button>
          <Button size="sm" onClick={() => onOpenChange(false)}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
