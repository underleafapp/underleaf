import { useState } from 'react';
import { DotsThreeIcon, SquaresFourIcon } from '@phosphor-icons/react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useDocumentStore } from '@/editor/document/store';
import { SaveStyleDialog } from './save-style-dialog';
import { StyleGallery } from './style-gallery';
import { downloadStyleFile, useStyleLibrary, type SavedStyle } from './style-library';
import { StyleThumbnail } from './style-thumbnail';
import type { useDocumentStyle } from './use-document-style';

type DocumentStyle = ReturnType<typeof useDocumentStyle>;
type DialogState = { kind: 'save' } | { kind: 'rename'; style: SavedStyle } | null;

/**
 * The style the document follows, and whether it still matches: the anchor of
 * the Style tab. Changing anything below makes it "Modified"; from here the
 * changes can be reverted, saved as a new style, or saved into the person's
 * own style.
 */
export function StyleCard({ documentStyle }: { documentStyle: DocumentStyle }) {
  const { style, known, changed, outdated, values } = documentStyle;
  const paperSize = useDocumentStore((s) => s.publishing.paperSize);
  const library = useStyleLibrary();
  const local = library.status === 'ready';
  const [dialog, setDialog] = useState<DialogState>(null);
  const modified = changed.size;
  const saved = library.saved.find((candidate) => candidate.id === style.id);

  const status = !known
    ? 'Saved on another computer'
    : outdated
      ? `${style.name} has been updated`
      : modified > 0
        ? `Modified · ${modified} ${modified === 1 ? 'change' : 'changes'}`
        : style.description;

  const saveAsNew = async ({ name, description, useAsDefault }: { name: string; description: string; useAsDefault: boolean }) => {
    const created = await library.create({ name, description, values });
    documentStyle.follow(created);
    if (useAsDefault) await library.setDefault(created.id);
    toast.success(`Saved ${created.name}`);
  };

  const updateSaved = async () => {
    if (!saved) return;
    const updated = await library.update(saved.id, { values });
    documentStyle.follow(updated);
    toast.success(`Updated ${updated.name}. Other documents keep their look until you apply the update there.`);
  };

  const rename = async (target: SavedStyle, name: string, description: string) => {
    const updated = await library.update(target.id, { name, description });
    if (style.id === updated.id && modified === 0) documentStyle.follow(updated);
  };

  return (
    <section className="px-3 pt-3 pb-2">
      <div className="flex gap-3 rounded-xl bg-secondary/60 p-2.5">
        <StyleThumbnail values={values} paperSize={paperSize} width={54} className="shrink-0 rounded-[3px] shadow-page" />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-start gap-1">
            <h3 className="min-w-0 flex-1 truncate pt-0.5 font-title text-base leading-tight text-foreground">{style.name}</h3>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Style actions" className="-mt-0.5 -mr-1" />}>
                <DotsThreeIcon className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-52">
                {local && <DropdownMenuItem onClick={() => setDialog({ kind: 'save' })}>Save as new style…</DropdownMenuItem>}
                {local && saved && modified > 0 && <DropdownMenuItem onClick={() => void updateSaved()}>Update “{saved.name}”</DropdownMenuItem>}
                {modified > 0 && known && <DropdownMenuItem onClick={documentStyle.revert}>Revert to {style.name}</DropdownMenuItem>}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => downloadStyleFile({ ...style, values })}>Export style file…</DropdownMenuItem>
                {local && saved && <DropdownMenuItem onClick={() => setDialog({ kind: 'rename', style: saved })}>Rename “{saved.name}”…</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <p className={`mt-0.5 line-clamp-2 text-xs leading-snug ${modified > 0 || outdated || !known ? 'text-foreground/80' : 'text-muted-foreground'}`}>{status}</p>
          <div className="mt-auto flex flex-wrap gap-1.5 pt-2">
            <StyleGallery
              documentStyle={documentStyle}
              onSaveCurrent={() => setDialog({ kind: 'save' })}
              onRename={(target) => setDialog({ kind: 'rename', style: target })}
              trigger={<Button size="xs" variant="secondary" className="bg-background hover:bg-fill-hover dark:bg-fill-pressed"><SquaresFourIcon data-icon="inline-start" />Styles</Button>}
            />
            {outdated && saved && <Button size="xs" variant="ghost" onClick={() => documentStyle.apply(saved)}>Apply update</Button>}
            {!known && local && <Button size="xs" variant="ghost" onClick={() => setDialog({ kind: 'save' })}>Save to my styles</Button>}
            {known && !outdated && modified > 0 && (
              local && saved
                ? <Button size="xs" variant="ghost" onClick={() => void updateSaved()}>Update style</Button>
                : local && <Button size="xs" variant="ghost" onClick={() => setDialog({ kind: 'save' })}>Save as style</Button>
            )}
            {known && modified > 0 && <Button size="xs" variant="ghost" onClick={documentStyle.revert}>Revert</Button>}
          </div>
        </div>
      </div>

      {dialog?.kind === 'save' && (
        <SaveStyleDialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          title="Save as style"
          initialName={!known ? style.name : style.builtIn ? `My ${style.name}` : `${style.name} copy`}
          confirmLabel="Save style"
          showDefault
          onSave={saveAsNew}
        />
      )}
      {dialog?.kind === 'rename' && (
        <SaveStyleDialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          title="Rename style"
          initialName={dialog.style.name}
          initialDescription={dialog.style.description}
          confirmLabel="Rename"
          onSave={({ name, description }) => rename(dialog.style, name, description)}
        />
      )}
    </section>
  );
}
