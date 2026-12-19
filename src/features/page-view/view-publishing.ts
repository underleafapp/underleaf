import { createContext, useContext, useSyncExternalStore } from 'react';
import { resolveTheme } from '@underleaf/document-core/theme';
import { useDocumentStore } from '@/editor/document/store';
import type { PublishingSettings } from '@/editor/document/schema';

/**
 * The publishing settings the editor draws with, which can differ from the document's own: in the continuous view
 * a light page follows the app's dark theme. Only the look on screen changes; the file, the pages view and print keep
 * the document's own colors. `null` (no canvas above) means the document's own settings.
 */
export const ViewPublishingContext = createContext<PublishingSettings | null>(null);

/** The settings to draw a block with: the canvas's view of the document, or the document's own. */
export function useViewPublishing(): PublishingSettings {
  const own = useDocumentStore((state) => state.publishing);
  return useContext(ViewPublishingContext) ?? own;
}

/** The dark surface a light page takes in a dark app: the app's own dark desk color, near enough. */
const DARK_VIEW_SURFACE = 'charcoal';

/** `publishing` as drawn on a dark app: a light page gets the dark surface; a page already dark keeps its own. */
export function darkViewPublishing(publishing: PublishingSettings): PublishingSettings {
  if (resolveTheme(publishing).dark) return publishing;
  const style = publishing.style && typeof publishing.style === 'object' ? publishing.style as Record<string, unknown> : {};
  return { ...publishing, style: { ...style, surface: DARK_VIEW_SURFACE } } as PublishingSettings;
}

function subscribeAppTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}

/** Whether the app is dark right now (`.dark` on `<html>`, set by the theme provider, system changes included). */
export function useAppDark(): boolean {
  return useSyncExternalStore(subscribeAppTheme, () => document.documentElement.classList.contains('dark'), () => false);
}
