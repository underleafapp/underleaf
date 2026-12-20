import { useEffect, useState, type ReactNode } from 'react';
import { CaretDownIcon, CaretRightIcon, FileTextIcon, PlusIcon, XIcon } from '@underleaf/document-export/product-icons';
import { toast } from 'sonner';
import { useDocumentStore } from '@/editor/document/store';
import { desktopApp } from '@/lib/desktop-app';
import { libraryFile } from '@/features/local/library-route';
import { cn } from '@/lib/utils';

type Tab = { path: string; title: string };
const KEY = 'underleaf:related-documents';

function groups(): Tab[][] {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return data.filter((group: unknown) => Array.isArray(group) && group.every(t =>
      typeof t?.path === 'string' && t.path.endsWith('.underleaf') && typeof t.title === 'string'));
  } catch {
    return [];
  }
}

function groupFor(path: string) {
  return groups().find(group => group.some(tab => tab.path === path)) ?? [];
}

/**
 * Claude Docs-style Tabs landmark: lists the current document and any related tabs
 * (kept local to this computer; each file retains its own history, exports and permissions),
 * with the active document's outline nested directly underneath.
 */
export function RelatedDocuments({ path, children }: { path: string; children?: ReactNode }) {
  const title = useDocumentStore(state => state.title) || 'Untitled';
  const [tabs, setTabs] = useState(() => groupFor(path));
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(true);

  const save = (next: Tab[]) => {
    const others = groups().filter(group => !group.some(tab => tab.path === path));
    if (next.length > 1) others.push(next);
    localStorage.setItem(KEY, JSON.stringify(others));
    setTabs(next.length > 1 ? next : []);
  };
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === KEY) setTabs(groupFor(path));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [path]);
  useEffect(() => {
    const current = groupFor(path);
    if (current.some(tab => tab.path === path && tab.title !== title)) {
      try { save(current.map(tab => tab.path === path ? { path, title } : tab)); }
      catch { toast.error('Could not update the tab name.'); }
    }
  }, [path, title]);

  const app = desktopApp();
  if (!app?.library || !app.openEditor) return children ? <>{children}</> : null;

  const open = async (existing?: Tab) => {
    if (busy || (!existing && !name.trim())) return;
    setBusy(true);
    try {
      let file = existing?.path;
      if (!file) {
        const created = await app.library!.create(name.trim());
        file = libraryFile(created.url);
        const current = groupFor(path);
        save([...(current.length ? current : [{ path, title }]), { path: file, title: name.trim() }]);
        setName('');
        setAdding(false);
      }
      await app.openEditor!('/live/' + encodeURIComponent('file:' + file), { related: true });
    } catch (error) {
      toast.error(String(error));
    } finally {
      setBusy(false);
    }
  };

  const displayedTabs: Tab[] = tabs.length > 0 ? tabs : [{ path, title }];

  return (
    <section aria-label="Related documents" className="text-ui">
      <div className="mb-1.5 flex items-center justify-between px-2">
        <span className="text-xs font-medium text-muted-foreground">Tabs</span>
        <button
          type="button"
          title="New related tab"
          aria-label="New related tab"
          onClick={() => setAdding(true)}
          className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground"
        >
          <PlusIcon className="size-3.5" />
        </button>
      </div>

      <ul className="space-y-0.5">
        {displayedTabs.map((tab) => {
          const active = tab.path === path;
          return (
            <li key={tab.path}>
              <div
                className={cn(
                  'group flex items-center gap-1 rounded-lg px-1.5 py-1 transition-colors',
                  active ? 'bg-fill-hover text-foreground font-medium' : 'text-muted-foreground hover:bg-fill-hover/60 hover:text-foreground',
                )}
              >
                {active && children ? (
                  <button
                    type="button"
                    aria-label={expanded ? 'Collapse outline' : 'Expand outline'}
                    aria-expanded={expanded}
                    onClick={() => setExpanded((current) => !current)}
                    className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                  >
                    {expanded ? <CaretDownIcon className="size-3" /> : <CaretRightIcon className="size-3" />}
                  </button>
                ) : (
                  <FileTextIcon className="mx-0.5 size-3.5 shrink-0 text-muted-foreground" />
                )}
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate py-0.5 text-left"
                  aria-current={active ? 'page' : undefined}
                  disabled={busy || active}
                  onClick={() => void open(tab)}
                >
                  {active ? title : tab.title}
                </button>
                {!active && (
                  <button
                    type="button"
                    className="rounded-md p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus:opacity-100 group-hover:opacity-100"
                    title="Remove tab and keep the file"
                    aria-label={`Remove ${tab.title} from tabs`}
                    disabled={busy}
                    onClick={() => save(groupFor(path).filter(t => t.path !== tab.path))}
                  >
                    <XIcon className="size-3.5" />
                  </button>
                )}
              </div>
              {active && children && expanded && (
                <div className="mt-1 mb-2 pl-3">
                  {children}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {adding && (
        <form className="mt-2 rounded-lg border border-line bg-background p-2 shadow-2xs" onSubmit={event => { event.preventDefault(); void open(); }}>
          <input
            autoFocus
            aria-label="New tab name"
            placeholder="Research notes"
            className="w-full rounded-md border border-line bg-background px-2 py-1 text-xs outline-none focus:border-brand/60"
            maxLength={150}
            disabled={busy}
            value={name}
            onChange={event => setName(event.target.value)}
            onKeyDown={event => { if (event.key === 'Escape') setAdding(false); }}
          />
          <p className="my-1.5 text-2xs leading-snug text-muted-foreground">Saved as a separate document in your library.</p>
          <div className="flex justify-end gap-2 text-xs">
            <button type="button" className="px-2 py-0.5 text-muted-foreground hover:text-foreground" disabled={busy} onClick={() => setAdding(false)}>Cancel</button>
            <button className="rounded-md bg-brand px-2 py-0.5 font-medium text-brand-foreground disabled:opacity-50" disabled={busy || !name.trim()}>Create tab</button>
          </div>
        </form>
      )}
    </section>
  );
}
