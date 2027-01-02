import { createContext, useContext, useSyncExternalStore } from 'react';
import { contrastRatio, mix, resolveTheme, SURFACES } from '@underleaf/document-core/theme';
import { useDocumentStore } from '@/editor/document/store';
import type { PublishingSettings } from '@underleaf/document-core/schema';

/**
 * The publishing settings the editor draws with, which can differ from the document's own: in the continuous view
 * a light page follows the app's dark theme. Only the look on screen changes; the file, the pages view and print keep
 * the document's own colors. `null` (no canvas above) means the document's own settings.
 */
export const ViewPublishingContext = createContext<PublishingSettings | null>(null);

/** True during static HTML/DOCX export so renderers use the exported document's own palette. */
export const StaticExportContext = createContext<boolean>(false);

/** The settings to draw a block with: the canvas's view of the document, or the document's own. */
export function useViewPublishing(): PublishingSettings {
  const own = useDocumentStore((state) => state.publishing);
  return useContext(ViewPublishingContext) ?? own;
}

/** The dark surface a light page takes in a dark app: the app's own dark desk color, near enough. */
const DARK_VIEW_SURFACE = 'charcoal';

function lift(color: string, bg: string, ink: string): string {
  let lifted = color;
  for (let step = 1; step <= 10 && contrastRatio(lifted, bg) < 5; step++) lifted = mix(color, ink, step / 10);
  return lifted;
}

/** Chart series on the screen's dark page: all lifted as the accent (the first series) is, or one stands out. */
export function useViewChartPalette(publishing: PublishingSettings): readonly string[] {
  const own = useDocumentStore((state) => state.publishing);
  const isExport = useContext(StaticExportContext);
  const theme = resolveTheme(publishing);
  if (isExport || !theme.dark || resolveTheme(own).dark) return theme.chart;
  return theme.chart.map((color) => lift(color, theme.bg, theme.ink));
}

/** `publishing` as drawn on a dark app: a light page gets the dark surface; a page already dark keeps its own. */
export function darkViewPublishing(publishing: PublishingSettings): PublishingSettings {
  const theme = resolveTheme(publishing);
  if (theme.dark) return publishing;
  const style = publishing.style && typeof publishing.style === 'object' ? publishing.style as Record<string, unknown> : {};
  // Keep the hue of links, diagram outlines and the first chart series when
  // the light page's accent would otherwise fall back to near-white ink.
  const { bg, ink } = SURFACES[DARK_VIEW_SURFACE];
  const accent = lift(theme.accent, bg, ink);
  return { ...publishing, style: { ...style, surface: DARK_VIEW_SURFACE, accent } } as PublishingSettings;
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
