import type * as React from 'react';
import { BookOpenIcon } from '@underleaf/document-export/product-icons';
import type { EntryKind } from '@underleaf/document-core/entry';
import { PathIcon, SignatureIcon } from '@/components/ui/icons';

/** Blocks that fit into any report, letter or paper. */
export const ENTRY_COMPONENT_ORDER = ['timeline', 'signature'] as const satisfies readonly EntryKind[];

/** Whole pages, edited in place. */
export const ENTRY_PAGE_ORDER = ['cover'] as const satisfies readonly EntryKind[];

type InsertEntryKind = (typeof ENTRY_COMPONENT_ORDER)[number] | (typeof ENTRY_PAGE_ORDER)[number];

/** Icon and search words for each record block, shared by the slash menu, the dock's Insert picker. */
export const ENTRY_INSERT_ICONS: Record<InsertEntryKind, React.ReactNode> = {
  timeline: <PathIcon className="size-4" />,
  signature: <SignatureIcon className="size-4" />,
  cover: <BookOpenIcon className="size-4" />,
};

export const ENTRY_INSERT_KEYWORDS: Record<InsertEntryKind, string[]> = {
  timeline: ['timeline', 'milestones', 'roadmap', 'schedule', 'history', 'dates'],
  signature: ['signature', 'sign', 'signatures', 'contract', 'agreement', 'approval'],
  cover: ['cover', 'cover page', 'title page', 'front page'],
};
