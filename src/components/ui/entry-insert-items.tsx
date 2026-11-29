import type * as React from 'react';
import type { EntryKind } from '@underleaf/document-core/entry';
import {
  BriefcaseIcon,
  EnvelopeSimpleIcon,
  ExamIcon,
  GraduationCap,
  IdentificationCardIcon,
  PathIcon,
  ReadCvLogoIcon,
  ReceiptIcon,
  RocketLaunchIcon,
  SignatureIcon,
  TrendUpIcon,
} from '@/components/ui/icons';

/** Icon and search words for each record block, shared by the slash menu, the dock's + menu and the side panel's Insert tab. */
export const ENTRY_INSERT_ICONS: Record<EntryKind, React.ReactNode> = {
  experience: <BriefcaseIcon className="size-4" />,
  education: <GraduationCap className="size-4" />,
  project: <RocketLaunchIcon className="size-4" />,
  contact: <IdentificationCardIcon className="size-4" />,
  problem: <ExamIcon className="size-4" />,
  stats: <TrendUpIcon className="size-4" />,
  timeline: <PathIcon className="size-4" />,
  memo: <EnvelopeSimpleIcon className="size-4" />,
  signature: <SignatureIcon className="size-4" />,
  resume: <ReadCvLogoIcon className="size-4" />,
  invoice: <ReceiptIcon className="size-4" />,
};

export const ENTRY_INSERT_KEYWORDS: Record<EntryKind, string[]> = {
  experience: ['experience', 'job', 'work', 'resume', 'cv', 'position', 'role'],
  education: ['education', 'degree', 'school', 'university', 'resume', 'cv'],
  project: ['project', 'portfolio', 'resume', 'cv'],
  contact: ['contact', 'header', 'name', 'email', 'resume', 'cv'],
  problem: ['problem', 'exercise', 'question', 'solution', 'homework', 'assignment'],
  stats: ['stats', 'figures', 'numbers', 'metrics', 'kpi', 'key figures', 'highlights', 'report'],
  timeline: ['timeline', 'milestones', 'roadmap', 'schedule', 'history', 'dates'],
  memo: ['memo', 'letter', 'to', 'from', 'subject', 'header', 'memorandum'],
  signature: ['signature', 'sign', 'signatures', 'contract', 'agreement', 'approval'],
  resume: ['resume', 'cv', 'curriculum vitae', 'jobs', 'experience', 'education', 'page'],
  invoice: ['invoice', 'bill', 'receipt', 'quote', 'estimate', 'payment', 'page'],
};

/** Blocks that fit into any report, letter or paper. */
export const ENTRY_COMPONENT_ORDER: readonly EntryKind[] = ['stats', 'timeline', 'memo', 'signature', 'problem'];

/** Whole pages, edited in place (the cover page, a document setting, is offered beside them). */
export const ENTRY_PAGE_ORDER: readonly EntryKind[] = ['resume', 'invoice'];
