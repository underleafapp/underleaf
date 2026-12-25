import { getSelectedCellsBorders, setCellBackground } from '@platejs/table';
import { TablePlugin, getOnSelectTableBorderFactory } from '@platejs/table/react';
import { useEditorRef, useEditorSelector, type PlateEditor } from 'platejs/react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ColorDropdownMenuItems } from '@/components/ui/font-color-toolbar-button';
import { DEFAULT_COLORS } from '@/components/ui/font-color-data';
import { ChevronDown } from '@/components/ui/icons';
import { FIELD } from '@/components/ui/inspector';
import { BorderAllIcon } from '@/components/ui/table-icons/border-all';
import { BorderBottomIcon } from '@/components/ui/table-icons/border-bottom';
import { BorderLeftIcon } from '@/components/ui/table-icons/border-left';
import { BorderNoneIcon } from '@/components/ui/table-icons/border-none';
import { BorderRightIcon } from '@/components/ui/table-icons/border-right';
import { BorderTopIcon } from '@/components/ui/table-icons/border-top';
import { cn } from '@/lib/utils';

const TRIGGER = cn(FIELD, 'justify-between bg-fill-hover font-normal text-foreground');

/** Fill of the selected cells, or of the cell at the caret. */
export function CellFillMenu({ value }: { value?: string }) {
  const editor = useEditorRef();
  const setFill = (color: string | null) =>
    setCellBackground(editor, { color, selectedCells: editor.getApi(TablePlugin).table.getSelectedCells() ?? [] });

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" aria-label="Cell fill" className={TRIGGER} />}>
        <span className="flex items-center gap-2">
          {value && <span className="ui-swatch size-3.5 rounded-full" style={{ backgroundColor: value }} />}
          {value ? DEFAULT_COLORS.find((color) => color.value.toLowerCase() === value.toLowerCase())?.name ?? value : 'None'}
        </span>
        <ChevronDown />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <ColorDropdownMenuItems className="px-2 capitalize" colors={DEFAULT_COLORS} color={value} updateColor={setFill} />
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => setFill(null)}>No fill</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const BORDERS = [
  { border: 'top', label: 'Top', Icon: BorderTopIcon },
  { border: 'right', label: 'Right', Icon: BorderRightIcon },
  { border: 'bottom', label: 'Bottom', Icon: BorderBottomIcon },
  { border: 'left', label: 'Left', Icon: BorderLeftIcon },
  { border: 'none', label: 'None', Icon: BorderNoneIcon },
  { border: 'outer', label: 'Outside', Icon: BorderAllIcon },
] as const;

function bordersOn(editor: PlateEditor): string {
  const state = getSelectedCellsBorders(editor);
  return BORDERS.filter(({ border }) => state[border]).map(({ border }) => border).join();
}

/** Borders of the selected cells, or of the cell at the caret. The menu stays open while sides are switched. */
export function CellBordersMenu() {
  const editor = useEditorRef();
  const on = useEditorSelector(bordersOn, []).split(',');
  const toggle = getOnSelectTableBorderFactory(editor);
  const shown = BORDERS.filter(({ border }) => on.includes(border) && border !== 'outer');

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" aria-label="Cell borders" className={TRIGGER} />}>
        <span className="truncate">{on.includes('none') ? 'None' : shown.length === 4 ? 'All sides' : shown.map(({ label }) => label).join(', ') || 'None'}</span>
        <ChevronDown />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {BORDERS.map(({ border, label, Icon }) => (
          <DropdownMenuCheckboxItem key={border} checked={on.includes(border)} onCheckedChange={toggle(border)}>
            <Icon />
            {label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
