import { useState } from 'react';
import { CaretRightIcon, DotsThreeIcon } from '@phosphor-icons/react';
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
 * The style the document follows. The card opens the gallery; one line says
 * whether the look still matches the style, with Revert beside it. Saving and
 * the rest sit in the card's menu, so the panel shows one action at a time.
 */
export function StyleCard({ documentStyle }: { documentStyle: DocumentStyle }) {
  const { style, known, changed, outdated, values } = documentStyle;
  const page = useDocumentStore((s) => s.publishing);
  const library = useStyleLibrary();
  const local = library.status === 'ready';
  const [dialog, setDialog] = useState<DialogState>(null);
  const edited = changed.size > 0;
  const saved = library.saved.find((candidate) => candidate.id === style.id);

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
    if (style.id === updated.id && !edited) documentStyle.follow(updated);
  };

  const status = !known
    ? <span>Saved on another computer</span>
    : outdated && saved
      ? <span>Updated since · <InlineAction onClick={() => documentStyle.apply(saved)}>Apply update</InlineAction></span>
      : edited
        ? (
          <span>
            Edited · <InlineAction onClick={documentStyle.revert}>Revert</InlineAction>
            {local && (saved
              ? <> · <InlineAction onClick={() => void updateSaved()}>Update style</InlineAction></>
              : <> · <InlineAction onClick={() => setDialog({ kind: 'save' })}>Save as style</InlineAction></>)}
          </span>
        )
        : null;

  return (
    <section className="px-3 pt-3 pb-1">
      <div className="flex items-center gap-1 rounded-xl bg-secondary/60 p-1.5 pr-1">
        <StyleGallery
          documentStyle={documentStyle}
          onSaveCurrent={() => setDialog({ kind: 'save' })}
          onRename={(target) => setDialog({ kind: 'rename', style: target })}
          trigger={
            <button type="button" aria-label={`Style: ${style.name}. Change style`} className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg p-1 text-left transition-colors hover:bg-fill-hover">
              <StyleThumbnail values={values} page={page} width={38} className="shrink-0 rounded-[2px] shadow-page" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-title text-base leading-tight text-foreground">{style.name}</span>
                <span className="text-xs text-muted-foreground">Change style</span>
              </span>
              <CaretRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          }
        />
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Style actions" className="self-start" />}>
            <DotsThreeIcon className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-52">
            {local && <DropdownMenuItem onClick={() => setDialog({ kind: 'save' })}>Save as new style…</DropdownMenuItem>}
            {local && saved && edited && <DropdownMenuItem onClick={() => void updateSaved()}>Update “{saved.name}”</DropdownMenuItem>}
            {local && saved && <DropdownMenuItem onClick={() => setDialog({ kind: 'rename', style: saved })}>Rename “{saved.name}”…</DropdownMenuItem>}
            {local && <DropdownMenuSeparator />}
            <DropdownMenuItem onClick={() => downloadStyleFile({ ...style, values })}>Export style file…</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {status && <p className="mt-1.5 px-2 text-xs text-muted-foreground">{status}</p>}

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

function InlineAction({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={onClick} className="cursor-pointer text-foreground underline decoration-line-strong underline-offset-2 hover:decoration-foreground">
      {children}
    </button>
  );
}
