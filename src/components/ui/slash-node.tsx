'use client';

import * as React from 'react';
import type { PlateEditor, PlateElementProps } from 'platejs/react';
import {
  BarChart3,
  BookBookmarkIcon,
  BracesIcon,
  CalendarIcon,
  CheckSquare,
  ChevronRightIcon,
  Code2,
  Columns3Icon,
  GitFork,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  ImageIcon,
  LightbulbIcon,
  ListIcon,
  Link2Icon,
  ListOrdered,
  Minus,
  PenTool,
  PilcrowIcon,
  Quote,
  RadicalIcon,
  Scissors,
  SigmaIcon,
  SuperscriptIcon,
  Table,
  TableOfContentsIcon,
  BriefcaseIcon,
  ExamIcon,
  GraduationCap,
  IdentificationCardIcon,
  RocketLaunchIcon,
} from "@/components/ui/icons";
import { type TComboboxInputElement, KEYS } from 'platejs';
import { PlateElement } from 'platejs/react';
import { THEOREM_KINDS, THEOREM_NAMES } from '@underleaf/document-core/theorem';
import { ENTRY_KIND_DEFINITIONS, ENTRY_KINDS, type EntryKind } from '@underleaf/document-core/entry';

import {
  insertBlock,
  insertInlineElement,
} from '@/components/editor/transforms';

import {
  InlineCombobox,
  InlineComboboxContent,
  InlineComboboxEmpty,
  InlineComboboxGroup,
  InlineComboboxGroupLabel,
  InlineComboboxInput,
  InlineComboboxItem,
} from './inline-combobox';

type SlashItemSet = {
  group: string;
  items: {
    icon: React.ReactNode;
    value: string;
    label: string;
    keywords?: string[];
    focusEditor?: boolean;
    onSelect: (editor: PlateEditor, value: string) => void;
  }[];
};

const ENTRY_SLASH_ICONS: Record<EntryKind, React.ReactNode> = {
  experience: <BriefcaseIcon className="size-4" />,
  education: <GraduationCap className="size-4" />,
  project: <RocketLaunchIcon className="size-4" />,
  contact: <IdentificationCardIcon className="size-4" />,
  problem: <ExamIcon className="size-4" />,
};

const ENTRY_SLASH_KEYWORDS: Record<EntryKind, string[]> = {
  experience: ['experience', 'job', 'work', 'resume', 'cv', 'position', 'role'],
  education: ['education', 'degree', 'school', 'university', 'resume', 'cv'],
  project: ['project', 'portfolio', 'resume', 'cv'],
  contact: ['contact', 'header', 'name', 'email', 'resume', 'cv'],
  problem: ['problem', 'exercise', 'question', 'solution', 'homework', 'assignment'],
};

const itemSets: SlashItemSet[] = [
  {
    group: 'Basic',
    items: [
      {
        icon: <PilcrowIcon className="size-4" />,
        keywords: ['paragraph', 'text', 'plain'],
        label: 'Text',
        value: KEYS.p,
      },
      {
        icon: <Heading1Icon className="size-4" />,
        keywords: ['title', 'h1', 'heading 1', '#'],
        label: 'Heading 1',
        value: KEYS.h1,
      },
      {
        icon: <Heading2Icon className="size-4" />,
        keywords: ['subtitle', 'h2', 'heading 2', '##'],
        label: 'Heading 2',
        value: KEYS.h2,
      },
      {
        icon: <Heading3Icon className="size-4" />,
        keywords: ['subheading', 'h3', 'heading 3', '###'],
        label: 'Heading 3',
        value: KEYS.h3,
      },
      {
        icon: <ListIcon className="size-4" />,
        keywords: ['unordered', 'ul', 'bullet', '-'],
        label: 'Bulleted list',
        value: KEYS.ul,
      },
      {
        icon: <ListOrdered className="size-4" />,
        keywords: ['ordered', 'ol', 'numbered', '1.'],
        label: 'Numbered list',
        value: KEYS.ol,
      },
      {
        icon: <CheckSquare className="size-4" />,
        keywords: ['checklist', 'task', 'checkbox', 'todo', '[]'],
        label: 'To-do list',
        value: KEYS.listTodo,
      },
      {
        icon: <ChevronRightIcon className="size-4" />,
        keywords: ['collapsible', 'expandable', 'toggle', 'accordion'],
        label: 'Toggle list',
        value: KEYS.toggle,
      },
      {
        icon: <Quote className="size-4" />,
        keywords: ['citation', 'blockquote', 'quote', '>'],
        label: 'Quote',
        value: KEYS.blockquote,
      },
      {
        icon: <Minus className="size-4" />,
        keywords: ['divider', 'line', 'separator', '---', 'hr'],
        label: 'Divider',
        value: KEYS.hr,
      },
      {
        icon: <LightbulbIcon className="size-4" />,
        keywords: ['note', 'alert', 'callout', 'info', 'tip'],
        label: 'Callout',
        value: KEYS.callout,
      },
    ].map((item) => ({
      ...item,
      onSelect: (editor, value) => {
        insertBlock(editor, value, { upsert: true });
      },
    })),
  },
  {
    group: 'Media',
    items: [
      {
        icon: <Code2 className="size-4" />,
        keywords: ['code', 'codeblock', 'syntax', '```'],
        label: 'Code block',
        value: KEYS.codeBlock,
      },
      {
        icon: <Table className="size-4" />,
        keywords: ['table', 'grid', 'rows', 'columns'],
        label: 'Table',
        value: KEYS.table,
      },
      {
        icon: <ImageIcon className="size-4" />,
        keywords: ['image', 'photo', 'picture', 'upload'],
        label: 'Image',
        value: KEYS.img,
      },
      {
        icon: <GitFork className="size-4" />,
        keywords: ['mermaid', 'diagram', 'flowchart', 'graph', 'sequence'],
        label: 'Diagram',
        value: 'mermaid',
      },
      {
        icon: <BarChart3 className="size-4" />,
        keywords: ['chart', 'barchart', 'plot', 'data', 'analytics'],
        label: 'Chart',
        value: 'barchart',
      },
      {
        icon: <PenTool className="size-4" />,
        keywords: ['drawing', 'canvas', 'sketch', 'paint'],
        label: 'Drawing',
        value: 'drawing',
      },
    ].map((item) => ({
      ...item,
      onSelect: (editor, value) => {
        insertBlock(editor, value, { upsert: true });
      },
    })),
  },
  {
    group: 'Records',
    items: ENTRY_KINDS.map((kind) => ({
      icon: ENTRY_SLASH_ICONS[kind],
      keywords: ENTRY_SLASH_KEYWORDS[kind],
      label: ENTRY_KIND_DEFINITIONS[kind].name,
      value: `entry:${kind}`,
      onSelect: (editor: PlateEditor, value: string) => {
        insertBlock(editor, value, { upsert: true });
      },
    })),
  },
  {
    group: 'Academic',
    items: [
      {
        focusEditor: false,
        icon: <RadicalIcon className="size-4" />,
        keywords: ['math', 'latex', 'formula', 'equation', 'katex', '$$'],
        label: 'Equation',
        value: KEYS.equation,
      },
      {
        icon: <BracesIcon className="size-4" />,
        keywords: ['bibliography', 'references', 'citations', 'bibtex'],
        label: 'Bibliography',
        value: 'bibliography',
      },
      ...THEOREM_KINDS.map((kind) => ({
        icon: <SigmaIcon className="size-4" />,
        keywords: ['theorem', 'academic', 'amsthm', kind],
        label: THEOREM_NAMES[kind],
        value: `theorem:${kind}`,
      })),
    ].map((item) => ({
      ...item,
      onSelect: (editor, value) => {
        insertBlock(editor, value, { upsert: true });
      },
    })),
  },
  {
    group: 'Layout',
    items: [
      {
        icon: <Columns3Icon className="size-4" />,
        keywords: ['columns', 'column', 'grid', 'split', 'layout'],
        label: 'Columns',
        value: 'action_three_columns',
      },
      {
        icon: <TableOfContentsIcon className="size-4" />,
        keywords: ['toc', 'outline', 'table of contents', 'index'],
        label: 'Table of contents',
        value: KEYS.toc,
      },
      {
        icon: <Scissors className="size-4" />,
        keywords: ['pagebreak', 'break', 'page', 'newpage', 'new page'],
        label: 'New page',
        value: 'pagebreak',
      },
    ].map((item) => ({
      ...item,
      onSelect: (editor, value) => {
        insertBlock(editor, value, { upsert: true });
      },
    })),
  },
  {
    group: 'Inline',
    items: [
      {
        focusEditor: false,
        icon: <RadicalIcon className="size-4" />,
        keywords: ['math', 'latex', 'inline', 'formula', '$'],
        label: 'Inline math',
        value: KEYS.inlineEquation,
      },
      {
        focusEditor: true,
        icon: <CalendarIcon className="size-4" />,
        keywords: ['time', 'today', 'date', 'calendar'],
        label: 'Date',
        value: KEYS.date,
      },
      {
        focusEditor: false,
        icon: <Link2Icon className="size-4" />,
        keywords: ['reference', 'ref', 'cross-reference', 'figure', 'table', 'equation', 'section', 'link'],
        label: 'Reference',
        value: 'action_reference',
      },
      {
        focusEditor: false,
        icon: <BookBookmarkIcon className="size-4" />,
        keywords: ['cite', 'citation', 'bibliography', 'source', 'cite', '[@'],
        label: 'Cite',
        value: 'action_cite',
      },
      {
        focusEditor: true,
        icon: <SuperscriptIcon className="size-4" />,
        keywords: ['citation', 'fn', 'footnote', 'reference', '[^]'],
        label: 'Footnote',
        value: 'action_footnote',
      },
    ].map((item) => ({
      ...item,
      onSelect: (editor, value) => {
        insertInlineElement(editor, value);
      },
    })),
  },
];

type SlashItem = SlashItemSet['items'][number] & { group: string };

const allItems: SlashItem[] = itemSets.flatMap(({ group, items }) =>
  items.map((item) => ({ ...item, group }))
);
const itemByValue = new Map(allItems.map((item) => [item.value, item]));

/**
 * How well an item answers the query: the name first, then the words inside
 * it, then its keywords. Zero means it does not match.
 */
export function scoreSlashItem(
  item: { label?: string; keywords?: string[] },
  search: string
): number {
  const query = search.trim().toLowerCase();
  if (!query) return 1;
  const label = (item.label ?? '').toLowerCase();
  const keywords = (item.keywords ?? []).map((keyword) => keyword.toLowerCase());
  if (label.startsWith(query)) return 100;
  if (label.split(/\s+/).some((word) => word.startsWith(query))) return 80;
  if (keywords.includes(query)) return 70;
  if (keywords.some((keyword) => keyword.startsWith(query))) return 60;
  if (label.includes(query)) return 40;
  if (keywords.some((keyword) => keyword.includes(query))) return 20;
  return 0;
}

const slashFilter = (
  item: { value: string; label?: string; keywords?: string[] },
  search: string
) => scoreSlashItem(itemByValue.get(item.value) ?? item, search) > 0;

function rankSlashItems(search: string): SlashItem[] {
  return allItems
    .map((item, index) => ({ index, item, score: scoreSlashItem(item, search) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item }) => item);
}

export function SlashInputElement(
  props: PlateElementProps<TComboboxInputElement>
) {
  const { editor, element } = props;
  const [search, setSearch] = React.useState('');
  const searching = search.trim().length > 0;

  const renderItem = ({ focusEditor, group, icon, keywords, label, value, onSelect }: SlashItem) => (
    <InlineComboboxItem
      key={value}
      value={value}
      onClick={() => onSelect(editor, value)}
      label={label}
      group={group}
      focusEditor={focusEditor}
      keywords={keywords}
      className="gap-2.5"
    >
      <span className="flex size-6 shrink-0 items-center justify-center rounded-md border border-border/70 bg-background text-muted-foreground [&_svg]:size-3.5">{icon}</span>
      <span className="truncate">{label}</span>
      {searching && <span className="ml-auto pl-3 text-muted-foreground text-xs">{group}</span>}
    </InlineComboboxItem>
  );

  return (
    <PlateElement {...props} as="span">
      <InlineCombobox
        element={element}
        trigger="/"
        value={search}
        setValue={setSearch}
        filter={slashFilter}
      >
        <InlineComboboxInput />

        <InlineComboboxContent align="start" className="w-72">
          <InlineComboboxEmpty>No matching blocks</InlineComboboxEmpty>

          {/* A search lists the best match first; browsing keeps the groups. */}
          {searching
            ? rankSlashItems(search).map(renderItem)
            : itemSets.map(({ group }) => (
                <InlineComboboxGroup key={group}>
                  <InlineComboboxGroupLabel>{group}</InlineComboboxGroupLabel>
                  {allItems.filter((item) => item.group === group).map(renderItem)}
                </InlineComboboxGroup>
              ))}
        </InlineComboboxContent>
      </InlineCombobox>

      {props.children}
    </PlateElement>
  );
}
