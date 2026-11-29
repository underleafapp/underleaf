import { useMemo } from 'react';
import {
  applyStyleValues,
  inferStyle,
  storedStyleRef,
  styleDifferences,
  styleValuesOf,
  type StyleDefinition,
  type StyleLayout,
  type StyleRef,
  type StyleValues,
} from '@underleaf/document-core/style';
import type { StyleTokens } from '@underleaf/document-core/theme';

import type { PublishingSettings } from '@/editor/document/schema';
import { useDocumentStore } from '@/editor/document/store';
import { useStyleLibrary, type SavedStyle } from './style-library';

export type StyleChange = { tokens?: Partial<StyleTokens>; layout?: Partial<StyleLayout> };

type Publishing = PublishingSettings & Record<string, unknown>;

export function refFor(style: StyleDefinition): StyleRef {
  const revision = (style as Partial<SavedStyle>).revision;
  return { id: style.id, name: style.name, ...(revision ? { revision } : {}) };
}

/** Merge a change into style values. */
export function withChange(values: StyleValues, change: StyleChange): StyleValues {
  return { ...values, tokens: { ...values.tokens, ...change.tokens }, layout: { ...values.layout, ...change.layout } };
}

/**
 * The document's style and what has changed since it was applied. Every edit
 * in the Style tab goes through `change`, so the stored settings always have
 * one shape: the style's values written out, plus the reference.
 */
export function useDocumentStyle() {
  const publishing = useDocumentStore((s) => s.publishing) as Publishing;
  const setPublishing = useDocumentStore((s) => s.setPublishing);
  const saved = useStyleLibrary((s) => s.saved);

  const state = useMemo(() => {
    const values = styleValuesOf(publishing);
    const { style, ref, known } = inferStyle(publishing, saved);
    const changed = new Set(styleDifferences(values, style.values));
    const library = saved.find((candidate) => candidate.id === style.id);
    // A saved style edited since this document took it on.
    const outdated = Boolean(library && ref.revision && library.revision !== ref.revision);
    return { values, style, ref, known, changed, outdated };
  }, [publishing, saved]);

  const write = (next: (previous: Publishing) => Publishing) => setPublishing((previous) => next(previous as Publishing));

  return {
    ...state,
    /** Change some primitives; the document keeps following its style, now modified. */
    change: (change: StyleChange) => write((previous) => {
      const current = styleValuesOf(previous);
      return applyStyleValues(previous, withChange(current, change), storedStyleRef(previous) ?? inferStyle(previous, saved).ref);
    }),
    /** Put one primitive (`tokens.accent`, `layout.fontSize`) back to the style's value. */
    reset: (key: string) => {
      const [group, name] = key.split('.') as ['tokens' | 'layout', string];
      state.changed.has(key) && write((previous) => {
        const current = styleValuesOf(previous);
        const next = { ...current, [group]: { ...current[group], [name]: (state.style.values[group] as Record<string, unknown>)[name] } } as StyleValues;
        return applyStyleValues(previous, next, storedStyleRef(previous) ?? state.ref);
      });
    },
    /** Take on a style whole; the document's own fields stay. */
    apply: (style: StyleDefinition) => write((previous) => applyStyleValues(previous, style.values, refFor(style))),
    /** Drop every change made since the style was applied. */
    revert: () => write((previous) => applyStyleValues(previous, state.style.values, state.ref)),
    /** Follow a style without changing any value (after saving the current look as that style). */
    follow: (style: StyleDefinition) => write((previous) => ({ ...previous, styleRef: refFor(style) })),
    /** Put back settings from before an apply, for Undo. */
    restore: (previous: PublishingSettings) => setPublishing(previous),
  };
}
