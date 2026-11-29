import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { CheckIcon, DotsThreeIcon, PlusIcon, UploadSimpleIcon } from '@phosphor-icons/react';
import { applyStyleValues, BUILT_IN_STYLES, type StyleDefinition } from '@underleaf/document-core/style';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { PublishingSettings } from '@/editor/document/schema';
import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';
import { downloadStyleFile, useStyleLibrary, type SavedStyle, type StyleFile } from './style-library';
import { StyleThumbnail } from './style-thumbnail';
import { refFor, type useDocumentStyle } from './use-document-style';

const TILE_WIDTH = 120;
const PREVIEW_DELAY_MS = 120;

type DocumentStyle = ReturnType<typeof useDocumentStyle>;

/**
 * Every style as a small printed page, in a flyout over the desk. Hovering a
 * style shows it on the document behind; clicking applies it. Applying over
 * changes asks first, offering to keep them as a style.
 */
export function StyleGallery({ trigger, documentStyle, onSaveCurrent, onRename }: {
  trigger: ReactElement;
  documentStyle: DocumentStyle;
  onSaveCurrent: () => void;
  onRename: (style: SavedStyle) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<StyleDefinition | null>(null);
  const publishing = useDocumentStore((s) => s.publishing);
  const setPreview = useDocumentStore((s) => s.setPreviewPublishing);
  const { saved, status, defaultStyleId, setDefault, remove, importFile } = useStyleLibrary();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const fileInput = useRef<HTMLInputElement>(null);
  const local = status === 'ready';
  const modified = documentStyle.changed.size;

  const stopPreview = () => { clearTimeout(timer.current); setPreview(null); };
  useEffect(() => () => { clearTimeout(timer.current); useDocumentStore.getState().setPreviewPublishing(null); }, []);

  const preview = (style: StyleDefinition) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPreview(applyStyleValues(publishing, style.values, refFor(style)) as PublishingSettings), PREVIEW_DELAY_MS);
  };

  const apply = (style: StyleDefinition) => {
    stopPreview();
    setPending(null);
    const before = useDocumentStore.getState().publishing;
    documentStyle.apply(style);
    setOpen(false);
    toast(`Applied ${style.name}`, { action: { label: 'Undo', onClick: () => documentStyle.restore(before) } });
  };

  const choose = (style: StyleDefinition) => {
    if (style.id === documentStyle.style.id && modified === 0) { setOpen(false); return; }
    if (modified > 0) { setPending(style); return; }
    apply(style);
  };

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const style = await importFile(JSON.parse(await file.text()) as StyleFile);
      toast.success(`Added ${style.name} to your styles`);
    } catch {
      toast.error("That file isn't an Underleaf style.");
    }
  };

  const tile = (style: StyleDefinition) => {
    const current = style.id === documentStyle.style.id;
    const isDefault = (defaultStyleId ?? 'builtin:classic') === style.id;
    return (
      <li key={style.id} className="group/tile relative flex flex-col gap-1.5" onMouseEnter={() => preview(style)} onMouseLeave={stopPreview}>
        <button
          type="button"
          onClick={() => choose(style)}
          aria-pressed={current}
          aria-label={`${style.name}${current ? ' (current)' : ''}`}
          title={style.description || style.name}
          className={cn(
            'cursor-pointer overflow-hidden rounded-[6px] shadow-page outline-offset-2 transition-transform duration-150 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-ring',
            current && 'outline-2 outline-brand outline-solid hover:translate-y-0',
          )}
        >
          <StyleThumbnail values={style.values} paperSize={publishing.paperSize} width={TILE_WIDTH} />
        </button>
        <div className="flex min-w-0 items-center gap-1">
          {current && <CheckIcon className="size-3 shrink-0 text-brand" weight="bold" />}
          <span className={cn('min-w-0 flex-1 truncate text-xs', current ? 'font-medium text-foreground' : 'text-foreground/85')}>{style.name}</span>
          {local && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={`More for ${style.name}`} className="opacity-0 group-hover/tile:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100" />}>
                <DotsThreeIcon className="size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-48">
                <DropdownMenuItem disabled={isDefault} onClick={() => void setDefault(style.id === 'builtin:classic' ? null : style.id).then(() => toast.success(`New documents will use ${style.name}`))}>
                  {isDefault ? 'Used for new documents' : 'Use for new documents'}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => downloadStyleFile(style)}>Export style file…</DropdownMenuItem>
                {!style.builtIn && (
                  <>
                    <DropdownMenuItem onClick={() => { setOpen(false); onRename(style as SavedStyle); }}>Rename…</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onClick={() => void remove(style.id).then(() => toast(`Deleted ${style.name}. Documents that use it keep their look.`))}>Delete</DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </li>
    );
  };

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={(next) => { setOpen(next); if (!next) { stopPreview(); setPending(null); } }}>
      <PopoverPrimitive.Trigger render={trigger} />
      <PopoverPrimitive.Portal>
        {/* Beside the whole panel, not the button, so the panel's settings and most of the page stay in view. */}
        <PopoverPrimitive.Positioner
          side="left"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          anchor={() => document.querySelector('[aria-label="Document panel"]')}
          className="z-50 outline-none"
        >
          <PopoverPrimitive.Popup
            aria-label="Styles"
            className="flex max-h-[min(80vh,46rem)] w-[19.5rem] flex-col surface-floating outline-none origin-(--transform-origin) transition duration-150 ease-out data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0"
          >
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [scrollbar-width:thin]">
              <p className="mb-3 text-xs text-muted-foreground">Hover to preview on your document. Click to apply.</p>
              <h3 className="mb-2 text-2xs font-medium text-ink-faint">Built-in</h3>
              <ul className="grid grid-cols-2 gap-x-4 gap-y-4">{BUILT_IN_STYLES.map(tile)}</ul>
              {local && (
                <>
                  <h3 className="mt-5 mb-2 text-2xs font-medium text-ink-faint">Your styles</h3>
                  <ul className="grid grid-cols-2 gap-x-4 gap-y-4">
                    {saved.map(tile)}
                    <li>
                      <button
                        type="button"
                        onClick={() => { setOpen(false); onSaveCurrent(); }}
                        className="flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[6px] border border-dashed border-line-strong text-xs text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
                        style={{ width: TILE_WIDTH, aspectRatio: '210 / 297' }}
                      >
                        <PlusIcon className="size-4" />
                        <span className="px-2 text-center leading-snug">Save this document's look</span>
                      </button>
                    </li>
                  </ul>
                </>
              )}
            </div>
            {pending ? (
              <div className="flex flex-col gap-2 border-t border-line px-4 py-3" role="alertdialog" aria-label="Replace changes">
                <p className="text-ui">Replace your {modified} {modified === 1 ? 'change' : 'changes'} with {pending.name}?</p>
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
                  {local && <Button size="sm" variant="secondary" onClick={() => { setPending(null); setOpen(false); onSaveCurrent(); }}>Save them as a style</Button>}
                  <Button size="sm" onClick={() => apply(pending)}>Replace</Button>
                </div>
              </div>
            ) : local && (
              <div className="flex items-center justify-between border-t border-line px-4 py-2">
                <span className="text-2xs text-muted-foreground">Styles are saved on this computer.</span>
                <Button size="xs" variant="ghost" onClick={() => fileInput.current?.click()}>
                  <UploadSimpleIcon data-icon="inline-start" />Import style file…
                </Button>
                <input ref={fileInput} type="file" accept=".underleaf-style,application/json" hidden onChange={(event) => { void onImport(event.target.files?.[0]); event.target.value = ''; }} />
              </div>
            )}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
