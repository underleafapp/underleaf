import * as React from 'react';

import type { PlateElementProps } from 'platejs/react';

import {
  PlateElement,
  useEditorRef,
  useEditorSelector,
  useFocusedLast,
  useReadOnly,
  useSelected,
} from 'platejs/react';

import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import {
  DIVIDER_COLORS,
  DIVIDER_VARIANTS,
  dividerColor,
  dividerStyle,
  dividerVariant,
  dividerWidth,
} from '@underleaf/document-export/divider-style';
import { DeleteIcon } from './semantic-icons';

type Fields = Record<string, unknown>;

/** The page's colors, copied onto the toolbar so its swatches match the document (it is portaled outside the sheet). */
const SHEET_VARIABLES = ['--ul-rule', '--ul-rule-strong', '--ul-ink', '--ul-accent'] as const;

export function HrElement(props: PlateElementProps) {
  const editor = useEditorRef();
  const readOnly = useReadOnly();
  const selected = useSelected();
  const focused = useFocusedLast();
  const collapsed = useEditorSelector((editor) => !editor.api.isExpanded(), []);
  const open = !readOnly && selected && focused && collapsed;
  const element = props.element as Fields;

  const ruleRef = React.useRef<HTMLDivElement>(null);
  const [colors, setColors] = React.useState<React.CSSProperties>({});
  React.useEffect(() => {
    if (!open || !ruleRef.current) return;
    const style = getComputedStyle(ruleRef.current);
    setColors(Object.fromEntries(SHEET_VARIABLES.map((name) => [name, style.getPropertyValue(name).trim() || undefined])));
  }, [open]);

  // Defaults are stored as no field, so a plain divider stays `---` in Markdown.
  const set = (fields: Fields) => {
    const at = editor.api.findPath(props.element);
    if (!at) return;
    editor.tf.withoutNormalizing(() => {
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) editor.tf.unsetNodes(key, { at });
        else editor.tf.setNodes({ [key]: value }, { at });
      }
    });
  };
  const remove = () => {
    const at = editor.api.findPath(props.element);
    if (at) editor.tf.removeNodes({ at });
    editor.tf.focus();
  };

  const variant = dividerVariant(element);
  const color = dividerColor(element);
  const short = dividerWidth(element) === 'short';

  return (
    <PlateElement {...props}>
      <Popover open={open} modal={false}>
        <PopoverAnchor asChild>
          <div ref={ruleRef} className="py-4" contentEditable={false}>
            <hr
              style={dividerStyle(element)}
              className={cn(
                'border-none',
                variant === 'space' && !readOnly && 'rounded-sm outline-1 outline-dashed outline-line',
                selected && focused && 'ring-2 ring-ring ring-offset-2',
                !readOnly && 'cursor-pointer'
              )}
            />
          </div>
        </PopoverAnchor>
        <PopoverContent
          side="bottom"
          sideOffset={6}
          aria-label="Divider style"
          data-underleaf-ui
          data-plate-prevent-deselect
          data-plate-prevent-unselect
          onOpenAutoFocus={(event) => event.preventDefault()}
          onMouseDown={(event) => event.preventDefault()}
          className="flex w-auto items-center gap-0.5 p-1"
          style={colors}
        >
          <div role="radiogroup" aria-label="Divider style" className="flex items-center gap-0.5">
            {DIVIDER_VARIANTS.map((option) => (
              <ToolButton
                key={option.value}
                label={option.label}
                pressed={option.value === variant}
                onClick={() => set({ variant: option.value === 'solid' ? undefined : option.value, style: undefined })}
              >
                <span className="flex h-4 w-6 items-center">
                  <span
                    className={cn('w-full', option.value === 'space' && 'h-2.5 rounded-[2px] border border-dashed border-current opacity-70')}
                    // Drawn in the toolbar's own color, so every line reads in light and dark; the swatches show the color.
                    style={option.value === 'space' ? undefined : { ...dividerStyle({ variant: option.value }), borderTopColor: 'currentColor', width: '100%', margin: 0 }}
                  />
                </span>
              </ToolButton>
            ))}
          </div>
          {variant !== 'space' && (
            <>
              <Divider />
              <div role="radiogroup" aria-label="Divider color" className="flex items-center gap-0.5">
                {DIVIDER_COLORS.map((option) => (
                  <ToolButton
                    key={option.value}
                    label={`${option.label} color`}
                    pressed={option.value === color}
                    onClick={() => set({ color: option.value === 'rule' ? undefined : option.value })}
                  >
                    <span
                      className="size-3.5 rounded-full ring-1 ring-foreground/25"
                      style={{ background: `var(--ul-${option.value}, ${option.value === 'accent' ? '#2563eb' : option.value === 'ink' ? '#1f2937' : '#cbd5e1'})` }}
                    />
                  </ToolButton>
                ))}
              </div>
              <Divider />
              <ToolButton label="Short" toggle pressed={short} onClick={() => set({ width: short ? undefined : 'short' })}>
                <span className="flex h-4 w-6 items-center justify-center">
                  <span className="h-0 w-2.5 border-t-[1.5px] border-current" />
                </span>
              </ToolButton>
            </>
          )}
          <Divider />
          <ToolButton label="Delete divider" onClick={remove}>
            <DeleteIcon className="size-4" />
          </ToolButton>
        </PopoverContent>
      </Popover>
      {props.children}
    </PlateElement>
  );
}

function ToolButton({ label, pressed, toggle, onClick, children }: {
  label: string;
  pressed?: boolean;
  /** An on/off button rather than one choice of a group. */
  toggle?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role={pressed === undefined || toggle ? undefined : 'radio'}
      aria-checked={toggle ? undefined : pressed}
      aria-pressed={toggle ? pressed : undefined}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'flex h-7 min-w-7 cursor-pointer items-center justify-center rounded-md px-1.5 text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
        pressed && 'bg-fill-selected text-foreground'
      )}
    >
      {children}
    </button>
  );
}

function Divider() {
  return <span aria-hidden className="mx-0.5 h-5 w-px bg-line" />;
}
