'use client';

import * as React from 'react';


import {
  BarChart3,
  BookBookmarkIcon,
  BracesIcon,
  FunctionGraph,
  CalendarIcon,
  Columns3Icon,
  FileCodeIcon,
  GitFork,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  ImageIcon,
  LightbulbIcon,
  Link2Icon,
  ListIcon,
  ListOrderedIcon,
  MinusIcon,
  PenTool,
  TerminalSquare,
  PilcrowIcon,
  PlusIcon,
  QuoteIcon,
  RadicalIcon,
  Scissors,
  SigmaIcon,
  SuperscriptIcon,
  TableIcon,
  TableOfContentsIcon,
} from "@/components/ui/icons";
import { KEYS } from 'platejs';
import { THEOREM_KINDS, THEOREM_NAMES } from '@underleaf/document-core/theorem';
import { type PlateEditor, useEditorRef } from 'platejs/react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/plate/dropdown-menu';
import {
  insertBlock,
  insertInlineElement,
} from '@/components/editor/transforms';
import { ENTRY_KIND_DEFINITIONS } from '@underleaf/document-core/entry';
import { ENTRY_COMPONENT_ORDER, ENTRY_INSERT_ICONS, ENTRY_PAGE_ORDER } from '@/components/ui/entry-insert-items';

import { ToolbarButton, ToolbarMenuGroup } from './toolbar';

type Group = {
  group: string;
  items: Item[];
};

type Item = {
  icon: React.ReactNode;
  value: string;
  onSelect: (editor: PlateEditor, value: string) => void;
  focusEditor?: boolean;
  label?: string;
};

export const insertGroups: Group[] = [
  {
    group: 'Basic blocks',
    items: [
      {
        icon: <PilcrowIcon />,
        label: 'Paragraph',
        value: KEYS.p,
      },
      {
        icon: <Heading1Icon />,
        label: 'Heading 1',
        value: 'h1',
      },
      {
        icon: <Heading2Icon />,
        label: 'Heading 2',
        value: 'h2',
      },
      {
        icon: <Heading3Icon />,
        label: 'Heading 3',
        value: 'h3',
      },
      {
        icon: <TableIcon />,
        label: 'Table',
        value: KEYS.table,
      },
      {
        icon: <FileCodeIcon />,
        label: 'Code',
        value: KEYS.codeBlock,
      },
      {
        icon: <QuoteIcon />,
        label: 'Quote',
        value: KEYS.blockquote,
      },
      {
        icon: <MinusIcon />,
        label: 'Divider',
        value: KEYS.hr,
      },
      {
        icon: <LightbulbIcon />,
        label: 'Callout',
        value: KEYS.callout,
      },
    ].map((item) => ({
      ...item,
      onSelect: (editor, value) => {
        insertBlock(editor, value);
      },
    })),
  },
  {
    group: 'Lists',
    items: [
      {
        icon: <ListIcon />,
        label: 'Bulleted list',
        value: KEYS.ul,
      },
      {
        icon: <ListOrderedIcon />,
        label: 'Numbered list',
        value: KEYS.ol,
      },
    ].map((item) => ({
      ...item,
      onSelect: (editor, value) => {
        insertBlock(editor, value);
      },
    })),
  },
  {
    group: 'Media',
    items: [
      {
        icon: <ImageIcon />,
        label: 'Image',
        value: KEYS.img,
      },
    ].map((item) => ({
      ...item,
      onSelect: (editor, value) => {
        insertBlock(editor, value);
      },
    })),
  },
  {
    group: 'Advanced blocks',
    items: [
      {
        icon: <TableOfContentsIcon />,
        // "Table of contents" does not fit a tile in the side panel.
        label: 'Contents',
        value: KEYS.toc,
      },
      {
        icon: <Columns3Icon />,
        label: 'Side by side',
        value: 'action_three_columns',
      },
      {
        focusEditor: false,
        icon: <RadicalIcon />,
        label: 'Equation',
        value: KEYS.equation,
      },
      {
        icon: <GitFork />,
        label: 'Diagram',
        value: 'mermaid',
      },
      {
        icon: <BarChart3 />,
        label: 'Chart',
        value: 'barchart',
      },
      {
        icon: <FunctionGraph />,
        label: 'Graph',
        value: 'plot',
      },
      {
        icon: <TerminalSquare />,
        label: 'Terminal',
        value: 'terminal',
      },
      {
        icon: <PenTool />,
        label: 'Drawing',
        value: 'drawing',
      },
      {
        icon: <Scissors />,
        label: 'New page',
        value: 'pagebreak',
      },
    ].map((item) => ({
      ...item,
      onSelect: (editor, value) => {
        insertBlock(editor, value);
      },
    })),
  },
  {
    group: 'Academic',
    items: [
      {
        icon: <BracesIcon />,
        label: 'Bibliography',
        value: 'bibliography',
      },
      ...THEOREM_KINDS.map((kind) => ({
        icon: <SigmaIcon />,
        label: THEOREM_NAMES[kind],
        value: `theorem:${kind}`,
      })),
    ].map((item) => ({
      ...item,
      onSelect: (editor: PlateEditor, value: string) => {
        insertBlock(editor, value);
      },
    })),
  },
  ...([['Components', ENTRY_COMPONENT_ORDER], ['Pages', ENTRY_PAGE_ORDER]] as const).map(([group, kinds]) => ({
    group,
    items: kinds.map((kind) => ({
      icon: ENTRY_INSERT_ICONS[kind],
      label: ENTRY_KIND_DEFINITIONS[kind].name,
      value: `entry:${kind}`,
      onSelect: (editor: PlateEditor, value: string) => {
        insertBlock(editor, value);
      },
    })),
  })),
  {
    group: 'Inline',
    items: [
      {
        icon: <Link2Icon />,
        label: 'Link',
        value: KEYS.link,
      },
      {
        focusEditor: true,
        icon: <CalendarIcon />,
        label: 'Date',
        value: KEYS.date,
      },
      {
        focusEditor: true,
        icon: <SuperscriptIcon />,
        label: 'Footnote',
        value: 'action_footnote',
      },
      {
        focusEditor: false,
        icon: <Link2Icon />,
        label: 'Reference',
        value: 'action_reference',
      },
      {
        focusEditor: false,
        icon: <BookBookmarkIcon />,
        label: 'Cite',
        value: 'action_cite',
      },
      {
        focusEditor: false,
        icon: <RadicalIcon />,
        label: 'Inline equation',
        value: KEYS.inlineEquation,
      },
    ].map((item) => ({
      ...item,
      onSelect: (editor, value) => {
        insertInlineElement(editor, value);
      },
    })),
  },
];

export function InsertToolbarButton(props: React.ComponentProps<typeof DropdownMenu>) {
  const editor = useEditorRef();
  const [open, setOpen] = React.useState(false);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false} {...props}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton pressed={open} tooltip="Insert" isDropdown>
          <PlusIcon />
        </ToolbarButton>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        className="flex max-h-[500px] min-w-0 flex-col overflow-y-auto"
        align="start"
      >
        {insertGroups.map(({ group, items: nestedItems }) => (
          <ToolbarMenuGroup key={group} label={group}>
            {nestedItems.map(({ icon, label, value, onSelect }) => (
              <DropdownMenuItem
                key={value}
                className="min-w-[180px]"
                onSelect={() => {
                  onSelect(editor, value);
                  editor.tf.focus();
                }}
              >
                {icon}
                {label}
              </DropdownMenuItem>
            ))}
          </ToolbarMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
