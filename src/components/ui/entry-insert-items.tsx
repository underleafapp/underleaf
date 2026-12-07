import type * as React from 'react';
import { BookOpenIcon } from '@phosphor-icons/react';
import type { EntryKind } from '@underleaf/document-core/entry';
import {
  EnvelopeSimpleIcon,
  ExamIcon,
  PathIcon,
  ReadCvLogoIcon,
  ReceiptIcon,
  SignatureIcon,
  TrendUpIcon,
} from '@/components/ui/icons';

/** Icon and search words for each record block, shared by the slash menu, the dock's + menu and the side panel's Insert tab. */
export const ENTRY_INSERT_ICONS: Record<EntryKind, React.ReactNode> = {
  problem: <ExamIcon className="size-4" />,
  stats: <TrendUpIcon className="size-4" />,
  timeline: <PathIcon className="size-4" />,
  memo: <EnvelopeSimpleIcon className="size-4" />,
  signature: <SignatureIcon className="size-4" />,
  resume: <ReadCvLogoIcon className="size-4" />,
  invoice: <ReceiptIcon className="size-4" />,
  cover: <BookOpenIcon className="size-4" />,
};

export const ENTRY_INSERT_KEYWORDS: Record<EntryKind, string[]> = {
  problem: ['problem', 'exercise', 'question', 'solution', 'homework', 'assignment'],
  stats: ['stats', 'figures', 'numbers', 'metrics', 'kpi', 'key figures', 'highlights', 'report'],
  timeline: ['timeline', 'milestones', 'roadmap', 'schedule', 'history', 'dates'],
  memo: ['memo', 'letter', 'to', 'from', 'subject', 'header', 'memorandum'],
  signature: ['signature', 'sign', 'signatures', 'contract', 'agreement', 'approval'],
  resume: ['resume', 'cv', 'curriculum vitae', 'jobs', 'experience', 'education', 'page'],
  cover: ['cover', 'cover page', 'title page', 'front page'],
  invoice: ['invoice', 'bill', 'receipt', 'quote', 'estimate', 'payment', 'page'],
};

/** Blocks that fit into any report, letter or paper. */
export const ENTRY_COMPONENT_ORDER: readonly EntryKind[] = ['stats', 'timeline', 'memo', 'signature', 'problem'];

/** Whole pages, edited in place. */
export const ENTRY_PAGE_ORDER: readonly EntryKind[] = ['cover', 'resume', 'invoice'];
