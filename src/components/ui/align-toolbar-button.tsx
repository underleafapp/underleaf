'use client';

import * as React from 'react';

import type { Alignment } from '@platejs/basic-styles';

import { TextAlignPlugin } from '@platejs/basic-styles/react';
import { useEditorPlugin } from 'platejs/react';
import { useSelectionProp } from '@/components/ui/selection-prop';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/plate/dropdown-menu';

import { ToolbarButton } from './toolbar';
import {
  AlignTextCenterIcon,
  AlignTextJustifyIcon,
  AlignTextLeftIcon,
  AlignTextRightIcon,
} from './semantic-icons';

const items = [
  {
    icon: AlignTextLeftIcon,
    value: 'left',
  },
  {
    icon: AlignTextCenterIcon,
    value: 'center',
  },
  {
    icon: AlignTextRightIcon,
    value: 'right',
  },
  {
    icon: AlignTextJustifyIcon,
    value: 'justify',
  },
];

export function AlignToolbarButton(props: React.ComponentProps<typeof DropdownMenu>) {
  const { editor, tf } = useEditorPlugin(TextAlignPlugin);
  const value =
    useSelectionProp({
      defaultValue: 'left',
      getProp: (node) => node.align,
    }) ?? 'left';

  const normalizedValue = value === 'start' ? 'left' : value === 'end' ? 'right' : value;
  const [open, setOpen] = React.useState(false);
  const IconValue =
    items.find((item) => item.value === normalizedValue)?.icon ?? AlignTextLeftIcon;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false} {...props}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton pressed={open} tooltip="Align" isDropdown>
          <IconValue />
        </ToolbarButton>
      </DropdownMenuTrigger>

      <DropdownMenuContent className="min-w-0" align="start">
        <DropdownMenuRadioGroup
          value={normalizedValue}
          onValueChange={(value) => {
            tf.textAlign.setNodes(value as Alignment);
            editor.tf.focus();
          }}
        >
          {items.map(({ icon: Icon, value: itemValue }) => (
            <DropdownMenuRadioItem
              key={itemValue}
              className="pl-2 data-[state=checked]:bg-accent *:first:[span]:hidden"
              value={itemValue}
              aria-label={`Align ${itemValue}`}
            >
              <Icon />
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
