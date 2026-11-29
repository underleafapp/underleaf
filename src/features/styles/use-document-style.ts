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
 * The document's style and what has changed since it was applied (its
 * typefaces, size, spacing or color; page layout is not part of a style). Every edit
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
    // A saved style edited since this document took it on. A new revision alone is not enough:
    // a style saved by an older version gets one when its page layout is dropped, though its look is the same.
    const outdated = Boolean(library && ref.revision && library.revision !== ref.revision && changed.size > 0);
    return { values, style, ref, known, changed, outdated };
  }, [publishing, saved]);

  const write = (next: (previous: Publishing) => Publishing) => setPublishing((previous) => next(previous as Publishing));

  return {
    ...state,
    /** Change part of the look; the document keeps following its style, now edited. */
    change: (change: StyleChange) => write((previous) => {
      const current = styleValuesOf(previous);
      return applyStyleValues(previous, withChange(current, change), storedStyleRef(previous) ?? inferStyle(previous, saved).ref);
    }),
    /** Take on a style; the page layout and the document's own fields stay. */
    apply: (style: StyleDefinition) => write((previous) => applyStyleValues(previous, style.values, refFor(style))),
    /** Drop every change made since the style was applied. */
    revert: () => write((previous) => applyStyleValues(previous, state.style.values, state.ref)),
    /** Follow a style without changing any value (after saving the current look as that style). */
    follow: (style: StyleDefinition) => write((previous) => ({ ...previous, styleRef: refFor(style) })),
    /** Put back settings from before an apply, for Undo. */
    restore: (previous: PublishingSettings) => setPublishing(previous),
  };
}
