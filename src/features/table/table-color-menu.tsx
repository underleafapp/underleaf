'use client';

import * as React from 'react';

import { setCellBackground } from '@platejs/table';
import { TablePlugin } from '@platejs/table/react';
import { useEditorRef } from 'platejs/react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/plate/dropdown-menu';
import {
  ColorDropdownMenuItems,
  DEFAULT_COLORS,
} from '@/components/ui/font-color-toolbar-button';
import { ToolbarButton, ToolbarMenuGroup } from '@/components/ui/toolbar';
import { ClearFormattingIcon, FillColorIcon } from '@/components/ui/semantic-icons';

/**
 * Cell background formatting is kept separate from table layout and selection
 * so it can evolve without pulling the table element into the menu boundary.
 */
export function TableColorMenu() {
  const [open, setOpen] = React.useState(false);
  const editor = useEditorRef();

  const onUpdateColor = React.useCallback(
    (color: string) => {
      setOpen(false);
      setCellBackground(editor, {
        color,
        selectedCells:
          editor.getApi(TablePlugin).table.getSelectedCells() ?? [],
      });
    },
    [editor]
  );

  const onClearColor = React.useCallback(() => {
    setOpen(false);
    setCellBackground(editor, {
      color: null,
      selectedCells: editor.getApi(TablePlugin).table.getSelectedCells() ?? [],
    });
  }, [editor]);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton tooltip="Background color">
          <FillColorIcon />
        </ToolbarButton>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start">
        <ToolbarMenuGroup label="Colors">
          <ColorDropdownMenuItems
            className="px-2"
            colors={DEFAULT_COLORS}
            updateColor={onUpdateColor}
          />
        </ToolbarMenuGroup>
        <DropdownMenuGroup>
          <DropdownMenuItem className="p-2" onClick={onClearColor}>
            <ClearFormattingIcon />
            <span>Clear</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
