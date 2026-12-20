import { FileTextIcon, FolderSimpleIcon, PlusIcon, WarningCircleIcon, XIcon } from '@underleaf/document-export/product-icons';

import { desktopApp } from '@/lib/desktop-app';
import { showNativeMenu } from '@/lib/native-ui';
import { cn } from '@/lib/utils';

import { folderName, pickAttachments, pickSourceFolder, useAgentAttachments, type PendingAttachment } from './agent-attachments';
import { useLocalAgentStore } from './local-agent-store';

const REMOVE = 'flex size-4 shrink-0 items-center justify-center rounded-sm text-ink-faint hover:bg-fill-hover hover:text-foreground';

/** Whether this app can attach files and folders to Agent messages. */
export function canAttach(): boolean {
  return typeof desktopApp()?.agents?.attach === 'function';
}

/**
 * What goes with the next message: the files attached to it (images as thumbnails) and the document's source
 * folders, which stay with the document for every message.
 */
export function MaterialShelf({ items, sources }: { items: PendingAttachment[]; sources: string[] }) {
  const remove = useAgentAttachments((state) => state.remove);
  const removeSource = useLocalAgentStore((state) => state.removeSource);
  if (items.length === 0 && sources.length === 0) return null;
  return (
    <div className="flex flex-col gap-1" data-underleaf-ui>
      {items.length > 0 && (
        <ul className="flex flex-wrap gap-1" aria-label="Attached files">
          {items.map((item) => (
            <li key={item.id} className="group relative" title={item.error ?? item.name}>
              {item.kind === 'image' && item.preview ? (
                <div
                  className={cn(
                    'size-11 overflow-hidden rounded-md bg-background ring-1 ring-line',
                    item.status === 'saving' && 'opacity-60',
                    item.status === 'failed' && 'ring-destructive',
                  )}
                >
                  <img src={item.preview} alt={item.name} className="size-full object-cover" draggable={false} />
                </div>
              ) : (
                <div
                  className={cn(
                    'flex h-11 max-w-44 items-center gap-1.5 rounded-md bg-background pr-6 pl-2 text-xs ring-1 ring-line',
                    item.status === 'saving' && 'opacity-60',
                    item.status === 'failed' && 'text-destructive ring-destructive',
                  )}
                >
                  {item.status === 'failed'
                    ? <WarningCircleIcon className="size-4 shrink-0" />
                    : <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />}
                  <span className="min-w-0 truncate">{item.name}</span>
                </div>
              )}
              <button
                type="button"
                onClick={() => remove(item.id)}
                aria-label={`Remove ${item.name}`}
                className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-foreground/75 text-background opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              >
                <XIcon className="size-2.5" strokeWidth={2.3} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {sources.length > 0 && (
        <ul className="flex flex-wrap gap-1" aria-label="Source folders">
          {sources.map((source) => (
            <li
              key={source}
              title={`${source}\nThe agent reads this folder for every message about this document.`}
              className="flex h-6 max-w-full min-w-0 items-center gap-1 rounded-md bg-background pr-1 pl-1.5 text-xs ring-1 ring-line"
            >
              <FolderSimpleIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate">{folderName(source)}</span>
              <button type="button" onClick={() => removeSource(source)} aria-label={`Stop using ${folderName(source)}`} className={REMOVE}>
                <XIcon className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One "+" for what goes with a message: files (the system's Open panel) or a folder of sources, in a system menu. */
export function AddMaterialButton({ sessionId, disabled }: { sessionId: string; disabled: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(event) => {
        const anchor = event.currentTarget;
        void showNativeMenu([
          { label: 'Attach Files…', run: () => void pickAttachments(sessionId) },
          { label: 'Add Folder…', run: () => void pickSourceFolder() },
        ], anchor);
      }}
      aria-label="Add files or a folder"
      title="Add files or a folder"
      className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-fill-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
    >
      <PlusIcon className="size-4" />
    </button>
  );
}
