import * as React from 'react';

import { ListStyleType, someList, toggleList } from '@platejs/list';
import { useEditorRef, useEditorSelector } from 'platejs/react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

import {
  ToolbarSplitButton,
  ToolbarSplitButtonPrimary,
  ToolbarSplitButtonSecondary,
} from './toolbar';
import { BulletedListIcon, NumberedListIcon } from './semantic-icons';

const BULLETED_STYLES = [
  { value: ListStyleType.Disc, label: (
      <div className="flex items-center gap-2">
        <div className="size-2 rounded-full border border-current bg-current" />
        Default
      </div>
    ) },
  { value: ListStyleType.Circle, label: (
      <div className="flex items-center gap-2">
        <div className="size-2 rounded-full border border-current" />
        Circle
      </div>
    ) },
  { value: ListStyleType.Square, label: (
      <div className="flex items-center gap-2">
        <div className="size-2 border border-current bg-current" />
        Square
      </div>
    ) },
];

const NUMBERED_STYLES = [
  { value: ListStyleType.Decimal, label: 'Decimal (1, 2, 3)' },
  { value: ListStyleType.LowerAlpha, label: 'Lower Alpha (a, b, c)' },
  { value: ListStyleType.UpperAlpha, label: 'Upper Alpha (A, B, C)' },
  { value: ListStyleType.LowerRoman, label: 'Lower Roman (i, ii, iii)' },
  { value: ListStyleType.UpperRoman, label: 'Upper Roman (I, II, III)' },
];

export function BulletedListToolbarButton() {
  return <ListSplitButton name="Bulleted list" icon={<BulletedListIcon className="size-4" />} styles={BULLETED_STYLES} />;
}

export function NumberedListToolbarButton() {
  return <ListSplitButton name="Numbered list" icon={<NumberedListIcon className="size-4" />} styles={NUMBERED_STYLES} />;
}

/** The button toggles the first style; its menu offers them all. */
function ListSplitButton({ name, icon, styles }: {
  name: string;
  icon: React.ReactNode;
  styles: ReadonlyArray<{ value: ListStyleType; label: React.ReactNode }>;
}) {
  const editor = useEditorRef();
  const [open, setOpen] = React.useState(false);
  const pressed = useEditorSelector(
    (editor) => someList(editor, styles.map((style) => style.value)),
    [styles]
  );
  const toggle = (listStyleType: ListStyleType) => toggleList(editor, { listStyleType });

  return (
    <ToolbarSplitButton pressed={open}>
      <ToolbarSplitButtonPrimary
        aria-label={name}
        aria-pressed={pressed}
        className="data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => toggle(styles[0]!.value)}
        data-state={pressed ? 'on' : 'off'}
      >
        {icon}
      </ToolbarSplitButtonPrimary>

      <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
        <DropdownMenuTrigger asChild>
          <ToolbarSplitButtonSecondary aria-label={`Choose ${name.toLowerCase()} style`} />
        </DropdownMenuTrigger>

        <DropdownMenuContent
          align="start"
          alignOffset={-32}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            editor.tf.focus();
          }}
        >
          <DropdownMenuGroup>
            {styles.map((style) => (
              <DropdownMenuItem key={style.value} onClick={() => toggle(style.value)}>
                {style.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </ToolbarSplitButton>
  );
}
