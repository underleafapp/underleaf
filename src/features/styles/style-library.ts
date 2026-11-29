import { create } from 'zustand';
import { BUILT_IN_STYLES, type StyleDefinition, type StyleValues } from '@underleaf/document-core/style';

import { apiRequest } from '@/lib/api-client';
import { isLocalMode } from '@/lib/product-mode';

/** A style the person saved on this computer. */
export interface SavedStyle extends StyleDefinition {
  revision: string;
  updatedAt: number;
}

/** A style file shared between people. */
export interface StyleFile {
  underleafStyle: 1;
  name: string;
  description: string;
  values: StyleValues;
}

interface StyleLibraryState {
  /** Saved styles; empty outside the local app, which has nowhere to keep them. */
  saved: SavedStyle[];
  defaultStyleId: string | null;
  status: 'idle' | 'loading' | 'ready' | 'unavailable';
  load: () => Promise<void>;
  create: (input: { name: string; description?: string; values: StyleValues }) => Promise<SavedStyle>;
  update: (id: string, changes: { name?: string; description?: string; values?: StyleValues }) => Promise<SavedStyle>;
  remove: (id: string) => Promise<void>;
  setDefault: (styleId: string | null) => Promise<void>;
  importFile: (file: StyleFile) => Promise<SavedStyle>;
}

const send = <T,>(path: string, method: string, body?: unknown): Promise<T> =>
  apiRequest(path, { relative: true, method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });

/** `user:<uuid>` → `<uuid>`, the id the server's routes take. */
const fileId = (id: string) => id.replace(/^user:/, '');

const replace = (styles: SavedStyle[], style: SavedStyle) =>
  [...styles.filter((candidate) => candidate.id !== style.id), style].sort((a, b) => a.name.localeCompare(b.name));

export const useStyleLibrary = create<StyleLibraryState>((set, get) => ({
  saved: [],
  defaultStyleId: null,
  status: 'idle',
  load: async () => {
    if (!isLocalMode()) { set({ status: 'unavailable' }); return; }
    if (get().status === 'loading') return;
    set({ status: 'loading' });
    try {
      const result = await apiRequest<{ styles: SavedStyle[]; defaultStyleId: string | null }>('/api/local/styles', { relative: true });
      set({ saved: result.styles, defaultStyleId: result.defaultStyleId, status: 'ready' });
    } catch {
      set({ status: 'unavailable' });
    }
  },
  create: async (input) => {
    const { style } = await send<{ style: SavedStyle }>('/api/local/styles', 'POST', input);
    set({ saved: replace(get().saved, style) });
    return style;
  },
  update: async (id, changes) => {
    const { style } = await send<{ style: SavedStyle }>(`/api/local/styles/${fileId(id)}`, 'PUT', changes);
    set({ saved: replace(get().saved, style) });
    return style;
  },
  remove: async (id) => {
    await send(`/api/local/styles/${fileId(id)}`, 'DELETE');
    set({ saved: get().saved.filter((style) => style.id !== id), defaultStyleId: get().defaultStyleId === id ? null : get().defaultStyleId });
  },
  setDefault: async (styleId) => {
    await send('/api/local/styles/default', 'PUT', { styleId });
    set({ defaultStyleId: styleId });
  },
  importFile: async (file) => {
    const { style } = await send<{ style: SavedStyle }>('/api/local/styles/import', 'POST', file);
    set({ saved: replace(get().saved, style) });
    return style;
  },
}));

/** Every style the gallery offers: built-ins, then the person's own. */
export function allStyles(saved: readonly SavedStyle[]): StyleDefinition[] {
  return [...BUILT_IN_STYLES, ...saved];
}

/** A style as a shareable `.underleaf-style` file. */
export function styleFileFor(style: StyleDefinition): StyleFile {
  return { underleafStyle: 1, name: style.name, description: style.description, values: style.values };
}

/** Download a style as `<name>.underleaf-style`. */
export function downloadStyleFile(style: StyleDefinition): void {
  const blob = new Blob([`${JSON.stringify(styleFileFor(style), null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${style.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Style'}.underleaf-style`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
