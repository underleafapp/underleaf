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
  InlineComboboxInput,
  InlineComboboxItem,
} from './inline-combobox';

type SlashItemSet = {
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
    items: [
      {
        icon: <Code2 className="size-4" />,
        keywords: ['code', 'codeblock', 'syntax', '```'],
        label: 'Code Block',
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
        label: 'Mermaid Diagram',
        value: 'mermaid',
      },
      {
        icon: <BarChart3 className="size-4" />,
        keywords: ['chart', 'barchart', 'plot', 'data', 'analytics'],
        label: 'Bar Chart',
        value: 'barchart',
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
      {
        icon: <PenTool className="size-4" />,
        keywords: ['drawing', 'canvas', 'sketch', 'paint'],
        label: 'Drawing Canvas',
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
    items: [
      {
        focusEditor: false,
        icon: <RadicalIcon className="size-4" />,
        keywords: ['math', 'latex', 'formula', 'equation', 'katex', '$$'],
        label: 'Math Equation',
        value: KEYS.equation,
      },
      {
        icon: <TableOfContentsIcon className="size-4" />,
        keywords: ['toc', 'outline', 'table of contents', 'index'],
        label: 'Table of Contents',
        value: KEYS.toc,
      },
      {
        icon: <Columns3Icon className="size-4" />,
        keywords: ['columns', 'column', 'grid', 'split', 'layout'],
        label: '3 Columns Layout',
        value: 'action_three_columns',
      },
      {
        icon: <Scissors className="size-4" />,
        keywords: ['pagebreak', 'break', 'page', 'newpage'],
        label: 'Page Break',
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
    items: [
      {
        focusEditor: false,
        icon: <RadicalIcon className="size-4" />,
        keywords: ['math', 'latex', 'inline', 'formula', '$'],
        label: 'Inline Math',
        value: KEYS.inlineEquation,
      },
      {
        focusEditor: true,
        icon: <CalendarIcon className="size-4" />,
        keywords: ['time', 'today', 'date', 'calendar'],
        label: 'Date Badge',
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

export function SlashInputElement(
  props: PlateElementProps<TComboboxInputElement>
) {
  const { editor, element } = props;

  return (
    <PlateElement {...props} as="span">
      <InlineCombobox element={element} trigger="/">
        <InlineComboboxInput />

        <InlineComboboxContent align="start" className="w-64 p-1">
          <InlineComboboxEmpty>No matching commands</InlineComboboxEmpty>

          {itemSets.flatMap(({ items }) => items).map(
            ({ focusEditor, icon, keywords, label, value, onSelect }) => (
              <InlineComboboxItem
                key={value}
                value={value}
                onClick={() => onSelect(editor, value)}
                label={label}
                focusEditor={focusEditor}
                keywords={keywords}
                className="h-auto gap-2 px-2 py-1.5 text-sm"
              >
                <span className="text-muted-foreground">{icon}</span>
                <span className="truncate">{label}</span>
              </InlineComboboxItem>
            ),
          )}
        </InlineComboboxContent>
      </InlineCombobox>

      {props.children}
    </PlateElement>
  );
}
