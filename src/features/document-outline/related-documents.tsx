import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/ui/icon-button';
import { Input } from '@/components/ui/input';
import { SidebarItem } from '@/components/ui/panel';
import { useEffect, useState } from 'react';
import { PlusIcon, XIcon } from '@underleaf/document-export/product-icons';
import { toast } from 'sonner';
import { useDocumentStore } from '@/editor/document/store';
import { desktopApp } from '@/lib/desktop-app';
import { libraryFile } from '@/features/local/library-route';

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

/** Keep tabs local to this computer. Each file retains its own history, exports and agent permissions. */
export function RelatedDocuments({ path }: { path: string }) {
  const title = useDocumentStore(state => state.title) || 'Untitled';
  const [tabs, setTabs] = useState(() => groupFor(path));
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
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
  if (!app?.library || !app.openEditor) return null;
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
  return (
    <section aria-label="Related documents" className="mt-4 text-ui">
      {tabs.map(tab => (
        <div key={tab.path} className="group flex items-center rounded-md hover:bg-fill-hover">
          <SidebarItem className="min-w-0 flex-1 truncate px-2 text-left font-normal aria-[current=page]:font-medium disabled:opacity-100"
            aria-current={tab.path === path ? 'page' : undefined} disabled={busy || tab.path === path}
            onClick={() => void open(tab)}><span className="truncate">{tab.path === path ? title : tab.title}</span></SidebarItem>
          {tab.path !== path && <IconButton size="xs" className="opacity-0 focus:opacity-100 group-hover:opacity-100"
            tooltip="Remove tab and keep the file" aria-label={`Remove ${tab.title} from tabs`} disabled={busy}
            onClick={() => save(groupFor(path).filter(t => t.path !== tab.path))}><XIcon className="size-4" /></IconButton>}
        </div>
      ))}
      {adding ? (
        <form className="mt-1" onSubmit={event => { event.preventDefault(); void open(); }}>
          <Input autoFocus aria-label="New tab name" placeholder="Research notes" className="h-7" maxLength={150}
            disabled={busy} value={name} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setAdding(false); }} />
          <p className="my-1 text-xs text-muted-foreground">Saved as a separate document in your library.</p>
          <div className="flex justify-end gap-3">
            <Button type="button" variant="ghost" size="xs" disabled={busy} onClick={() => setAdding(false)}>Cancel</Button>
            <Button type="submit" variant="brand" size="xs" disabled={busy || !name.trim()}>Create tab</Button>
          </div>
        </form>
      ) : <Button variant="ghost" size="sm" className="px-2 text-muted-foreground hover:text-foreground" onClick={() => setAdding(true)}>
        <PlusIcon className="size-4" />New related tab
      </Button>}
    </section>
  );
}
