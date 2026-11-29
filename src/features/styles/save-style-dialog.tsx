import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

/** Name a new style (or rename one). The document then follows it. */
export function SaveStyleDialog({ open, onOpenChange, title, initialName, initialDescription = '', confirmLabel, showDefault, onSave }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  initialName: string;
  initialDescription?: string;
  confirmLabel: string;
  /** Offer "Use for new documents". */
  showDefault?: boolean;
  onSave: (input: { name: string; description: string; useAsDefault: boolean }) => Promise<void>;
}) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [useAsDefault, setUseAsDefault] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) { setError('Give the style a name.'); return; }
    setBusy(true);
    setError(null);
    try {
      await onSave({ name: name.trim(), description: description.trim(), useAsDefault });
      onOpenChange(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The style could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Saves fonts, colors, layout and numbering. Titles, header and footer text, and the watermark stay with each document.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <label className="flex flex-col gap-1.5 text-ui">
            Name
            <Input autoFocus value={name} maxLength={80} onFocus={(event) => event.target.select()} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5 text-ui">
            <span>Description <span className="text-muted-foreground">(optional)</span></span>
            <Input value={description} maxLength={240} placeholder="What it's for, e.g. lab reports" onChange={(event) => setDescription(event.target.value)} />
          </label>
          {showDefault && (
            <div className="flex items-center gap-2 text-ui">
              <Checkbox id="save-style-default" checked={useAsDefault} onCheckedChange={setUseAsDefault} />
              <label htmlFor="save-style-default">Use for new documents</label>
            </div>
          )}
          {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>{confirmLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
