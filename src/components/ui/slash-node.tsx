'use client';

import * as React from 'react';
import type { PlateEditor, PlateElementProps } from 'platejs/react';
import {
  BarChart3,
  BookOpen,
  CalendarIcon,
  CheckSquare,
  ChevronRightIcon,
  Code2,
  Columns3Icon,
  GitFork,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  HelpCircle,
  ImageIcon,
  LightbulbIcon,
  ListIcon,
  ListOrdered,
  Minus,
  PenTool,
  PilcrowIcon,
  Quote,
  RadicalIcon,
  Scissors,
  SuperscriptIcon,
  Table,
  TableOfContentsIcon,
} from 'lucide-react';
import { type TComboboxInputElement, KEYS } from 'platejs';
import { PlateElement } from 'platejs/react';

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

type Group = {
  group: string;
  items: {
    icon: React.ReactNode;
    value: string;
    label: string;
    description?: string;
    keywords?: string[];
    focusEditor?: boolean;
    onSelect: (editor: PlateEditor, value: string) => void;
  }[];
};

const groups: Group[] = [
  {
    group: 'Basic blocks',
    items: [
      {
        icon: <PilcrowIcon className="size-4" />,
        keywords: ['paragraph', 'text', 'plain'],
        label: 'Text',
        description: 'Just start writing with plain text.',
        value: KEYS.p,
      },
      {
        icon: <Heading1Icon className="size-4" />,
        keywords: ['title', 'h1', 'heading 1', '#'],
        label: 'Heading 1',
        description: 'Large section heading.',
        value: KEYS.h1,
      },
      {
        icon: <Heading2Icon className="size-4" />,
        keywords: ['subtitle', 'h2', 'heading 2', '##'],
        label: 'Heading 2',
        description: 'Medium subsection heading.',
        value: KEYS.h2,
      },
      {
        icon: <Heading3Icon className="size-4" />,
        keywords: ['subheading', 'h3', 'heading 3', '###'],
        label: 'Heading 3',
        description: 'Small subsection heading.',
        value: KEYS.h3,
      },
      {
        icon: <ListIcon className="size-4" />,
        keywords: ['unordered', 'ul', 'bullet', '-'],
        label: 'Bulleted list',
        description: 'Create a simple bulleted list.',
        value: KEYS.ul,
      },
      {
        icon: <ListOrdered className="size-4" />,
        keywords: ['ordered', 'ol', 'numbered', '1.'],
        label: 'Numbered list',
        description: 'Create a list with numbering.',
        value: KEYS.ol,
      },
      {
        icon: <CheckSquare className="size-4" />,
        keywords: ['checklist', 'task', 'checkbox', 'todo', '[]'],
        label: 'To-do list',
        description: 'Track tasks with a to-do list.',
        value: KEYS.listTodo,
      },
      {
        icon: <ChevronRightIcon className="size-4" />,
        keywords: ['collapsible', 'expandable', 'toggle', 'accordion'],
        label: 'Toggle list',
        description: 'Toggles can show and hide content.',
        value: KEYS.toggle,
      },
      {
        icon: <Quote className="size-4" />,
        keywords: ['citation', 'blockquote', 'quote', '>'],
        label: 'Quote',
        description: 'Capture a quote or citation.',
        value: KEYS.blockquote,
      },
      {
        icon: <Minus className="size-4" />,
        keywords: ['divider', 'line', 'separator', '---', 'hr'],
        label: 'Divider',
        description: 'Visually divide sections with a line.',
        value: KEYS.hr,
      },
      {
        icon: <LightbulbIcon className="size-4" />,
        keywords: ['note', 'alert', 'callout', 'info', 'tip'],
        label: 'Callout',
        description: 'Make writing stand out with an icon card.',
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
    group: 'Code & Data',
    items: [
      {
        icon: <Code2 className="size-4" />,
        keywords: ['code', 'codeblock', 'syntax', '```'],
        label: 'Code Block',
        description: 'Syntax-highlighted code snippet.',
        value: KEYS.codeBlock,
      },
      {
        icon: <Table className="size-4" />,
        keywords: ['table', 'grid', 'rows', 'columns'],
        label: 'Table',
        description: 'Insert a responsive grid table.',
        value: KEYS.table,
      },
      {
        icon: <ImageIcon className="size-4" />,
        keywords: ['image', 'photo', 'picture', 'upload'],
        label: 'Image',
        description: 'Upload or insert an image.',
        value: KEYS.img,
      },
      {
        icon: <GitFork className="size-4" />,
        keywords: ['mermaid', 'diagram', 'flowchart', 'graph', 'sequence'],
        label: 'Mermaid Diagram',
        description: 'Flowcharts, sequences, and diagrams.',
        value: 'mermaid',
      },
      {
        icon: <BarChart3 className="size-4" />,
        keywords: ['chart', 'barchart', 'plot', 'data', 'analytics'],
        label: 'Bar Chart',
        description: 'Interactive data visualization chart.',
        value: 'barchart',
      },
      {
        icon: <PenTool className="size-4" />,
        keywords: ['drawing', 'canvas', 'sketch', 'paint', 'excalidraw'],
        label: 'Drawing Canvas',
        description: 'Freehand sketch and draw canvas.',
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
    group: 'Academic & Math',
    items: [
      {
        focusEditor: false,
        icon: <RadicalIcon className="size-4" />,
        keywords: ['math', 'latex', 'formula', 'equation', 'katex', '$$'],
        label: 'Math Equation',
        description: 'Display block math equation (LaTeX).',
        value: KEYS.equation,
      },
      {
        icon: <BookOpen className="size-4" />,
        keywords: ['theorem', 'definition', 'lemma', 'axiom', 'proof', 'academic'],
        label: 'Theorem / Definition',
        description: 'Formal academic theorem or definition.',
        value: 'definition',
      },
      {
        icon: <HelpCircle className="size-4" />,
        keywords: ['problem', 'exercise', 'question', 'homework', 'solution'],
        label: 'Problem & Solution',
        description: 'Academic exercise problem card.',
        value: 'problem',
      },
      {
        icon: <TableOfContentsIcon className="size-4" />,
        keywords: ['toc', 'outline', 'table of contents', 'index'],
        label: 'Table of Contents',
        description: 'Auto-generated outline of headings.',
        value: KEYS.toc,
      },
      {
        icon: <Columns3Icon className="size-4" />,
        keywords: ['columns', 'column', 'grid', 'split', 'layout'],
        label: '3 Columns Layout',
        description: 'Multi-column side-by-side layout.',
        value: 'action_three_columns',
      },
      {
        icon: <Scissors className="size-4" />,
        keywords: ['pagebreak', 'break', 'page', 'typst'],
        label: 'Page Break',
        description: 'Forces subsequent content to a new PDF page.',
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
    group: 'Inline Elements',
    items: [
      {
        focusEditor: false,
        icon: <RadicalIcon className="size-4" />,
        keywords: ['math', 'latex', 'inline', 'formula', '$'],
        label: 'Inline Math',
        description: 'Inline KaTeX formula: $E=mc^2$.',
        value: KEYS.inlineEquation,
      },
      {
        focusEditor: true,
        icon: <CalendarIcon className="size-4" />,
        keywords: ['time', 'today', 'date', 'calendar'],
        label: 'Date Badge',
        description: 'Insert today or a dynamic date badge.',
        value: KEYS.date,
      },
      {
        focusEditor: true,
        icon: <SuperscriptIcon className="size-4" />,
        keywords: ['citation', 'fn', 'footnote', 'reference', '[^]'],
        label: 'Footnote',
        description: 'Add a numbered footnote reference.',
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

        <InlineComboboxContent className="w-72 shadow-xl border border-border/80 bg-popover motion-reduce:animate-none">
          <InlineComboboxEmpty>No matching commands</InlineComboboxEmpty>

          {groups.map(({ group, items }) => (
            <InlineComboboxGroup key={group}>
              <InlineComboboxGroupLabel>{group}</InlineComboboxGroupLabel>

              {items.map(
                ({ focusEditor, icon, keywords, label, description, value, onSelect }) => (
                  <InlineComboboxItem
                    key={value}
                    value={value}
                    onClick={() => onSelect(editor, value)}
                    label={label}
                    focusEditor={focusEditor}
                    group={group}
                    keywords={keywords}
                    className="flex items-center gap-2.5 px-2.5 py-1.5 h-auto rounded-lg text-xs"
                  >
                    <div className="flex size-6 shrink-0 items-center justify-center rounded-md border border-border/60 bg-muted/60 text-muted-foreground group-hover:text-foreground">
                      {icon}
                    </div>
                    <div className="flex flex-col min-w-0 flex-1">
                      <span className="font-medium text-foreground truncate">{label}</span>
                      {description && (
                        <span className="text-[10px] text-muted-foreground truncate opacity-80">
                          {description}
                        </span>
                      )}
                    </div>
                  </InlineComboboxItem>
                )
              )}
            </InlineComboboxGroup>
          ))}
        </InlineComboboxContent>
      </InlineCombobox>

      {props.children}
    </PlateElement>
  );
}
