import * as React from 'react';

import type { PointRef, TElement } from 'platejs';

import { Combobox } from '@base-ui/react/combobox';
import {
  type UseComboboxInputResult,
  useComboboxInput,
  useHTMLInputCursorState,
} from '@platejs/combobox/react';
import { cva } from 'class-variance-authority';
import { useComposedRef, useEditorRef } from 'platejs/react';

import { cancelAtStart, restoreEditorFocus } from './inline-combobox-focus';
import { useNativeMenu } from '@/components/ui/use-native-menu';
import { cn } from '@/lib/utils';

type InlineComboboxContextValue = {
  anchorRef: React.RefObject<HTMLSpanElement | null>;
  cancelInput: UseComboboxInputResult['cancelInput'];
  inputProps: UseComboboxInputResult['props'];
  inputRef: React.RefObject<HTMLInputElement | null>;
  removeInput: UseComboboxInputResult['removeInput'];
  search: string;
  trigger: string;
};

const InlineComboboxContext = React.createContext<InlineComboboxContextValue>(
  null as unknown as InlineComboboxContextValue
);

type InlineComboboxOption = { value: string; label: string };

type InlineComboboxProps<Option extends InlineComboboxOption> = {
  children: React.ReactNode;
  element: TElement;
  trigger: string;
  items: readonly Option[];
  filteredItems?: readonly Option[];
  showEmpty?: boolean;
  value: string;
  setValue: (value: string) => void;
};

function InlineCombobox<Option extends InlineComboboxOption>({
  children,
  element,
  items,
  filteredItems = items,
  showEmpty = false,
  setValue,
  trigger,
  value,
}: InlineComboboxProps<Option>) {
  const editor = useEditorRef();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const anchorRef = React.useRef<HTMLSpanElement>(null);
  const cursorState = useHTMLInputCursorState(inputRef);

  /**
   * Track the point just before the input element so we know where to
   * insertText if the combobox closes due to a selection change.
   */
  const insertPointRef = React.useRef<PointRef | null>(null);

  React.useEffect(() => {
    insertPointRef.current?.unref();
    insertPointRef.current = null;

    const path = editor.api.findPath(element);

    if (!path) return;

    const point = editor.api.before(path);

    if (!point) return;

    const pointRef = editor.api.pointRef(point);
    insertPointRef.current = pointRef;

    return () => {
      if (insertPointRef.current === pointRef) {
        insertPointRef.current = null;
      }
      pointRef.unref();
    };
  }, [editor, element]);

  const { cancelInput, props: inputProps, removeInput } = useComboboxInput({
    cancelInputOnBlur: true,
    cursorState,
    autoFocus: true,
    ref: inputRef,
    onCancelInput: (cause) => {
      // Clicking away from a bare "/" (to use the side panel instead, say) leaves no stray "/" behind.
      const abandoned = (cause === 'blur' || cause === 'deselect') && value === '';
      if (cause !== 'backspace' && !abandoned) {
        const at = insertPointRef.current?.current;
        const text = trigger + value;
        editor.tf.insertText(text, { at: at ?? undefined });
        // Typing carries on after the text that was handed back.
        if (cause === 'manual' && at) {
          editor.tf.select({ offset: at.offset + text.length, path: at.path });
        }
      }
      if (cause === 'arrowLeft' || cause === 'arrowRight') {
        editor.tf.move({
          distance: 1,
          reverse: cause === 'arrowLeft',
        });
      }
      // Escape, Backspace past the trigger and the arrows close the menu too: hand focus back as a pick does.
      if (cause !== 'blur' && cause !== 'deselect') restoreEditorFocus(editor);
    },
  });

  // Nothing matches and the query now holds a space: this is prose that
  // happens to start with the trigger, so hand it back to the document.
  const isProse = filteredItems.length === 0 && /\s/.test(value);
  React.useEffect(() => {
    if (isProse) cancelInput('manual', true);
  }, [isProse, cancelInput]);

  const contextValue: InlineComboboxContextValue = React.useMemo(
    () => ({
      anchorRef,
      cancelInput,
      inputProps,
      inputRef,
      removeInput,
      search: value,
      trigger,
    }),
    [
      anchorRef,
      cancelInput,
      trigger,
      inputRef,
      inputProps,
      removeInput,
      value,
    ]
  );

  return (
    <span contentEditable={false}>
      <Combobox.Root
        items={items}
        filteredItems={filteredItems}
        inputValue={value}
        onInputValueChange={setValue}
        open={filteredItems.length > 0 || showEmpty}
        // "always" also highlights the first row before anything is typed, so
        // Enter works straight after the trigger. The runtime accepts it; the
        // public prop type lists only the boolean.
        autoHighlight={'always' as unknown as boolean}
        inline
      >
        <InlineComboboxContext.Provider value={contextValue}>
          {children}
        </InlineComboboxContext.Provider>
      </Combobox.Root>
    </span>
  );
}

const InlineComboboxInput = ({
  className,
  ref: propRef,
  ...props
}: React.HTMLAttributes<HTMLInputElement> & {
  ref?: React.RefObject<HTMLInputElement | null>;
}) => {
  const {
    anchorRef,
    cancelInput,
    inputProps,
    inputRef: contextRef,
    search: value,
    trigger,
  } = React.useContext(InlineComboboxContext);

  const ref = useComposedRef(propRef, contextRef);

  /**
   * To create an auto-resizing input, we render a visually hidden span
   * containing the input value and position the input element on top of it.
   * This works well for all cases except when input exceeds the width of the
   * container.
   */

  return (
    <>
      {/* The menu hangs from this fixed point, not from the input, which grows as you type. */}
      <span ref={anchorRef}>{trigger}</span>

      <span className="relative min-h-[1lh]">
        <span
          // Room for the caret: an input exactly as wide as its text scrolls the first character out of view in WebKit.
          className="invisible overflow-hidden pr-[3px] text-nowrap"
          aria-hidden="true"
        >
          {value || '\u200B'}
        </span>

        <Combobox.Input // same face as the sizing span, a little wider than the text so nothing scrolls out of view
          ref={ref}
          className={cn(
            'absolute top-0 left-0 h-full w-[calc(100%+6px)] bg-transparent p-0 outline-none [font:inherit] [font-kerning:inherit] [letter-spacing:inherit] [word-spacing:inherit]',
            className
          )}
          {...inputProps}
          {...props}
          onKeyDown={(event) => {
            if (cancelAtStart(event, cancelInput)) return;
            inputProps.onKeyDown?.(event);
            props.onKeyDown?.(event);
          }}
        />
      </span>
    </>
  );
};

InlineComboboxInput.displayName = 'InlineComboboxInput';

const MENU_MAX_HEIGHT = 340;
const InlineComboboxContent = ({
  align = 'center',
  className,
  native = false,
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof Combobox.Popup> &
  Pick<React.ComponentProps<typeof Combobox.Positioner>, 'align' | 'sideOffset'> & { /** Drawn as the system's menu (`native-menu`). */ native?: boolean }) => {
  const { anchorRef } = React.useContext(InlineComboboxContext);
  // The side is chosen once, when the menu opens. Filtering changes the
  // menu's height, and re-deciding then would flip it across the line.
  const [side, setSide] = React.useState<'bottom' | 'top'>('bottom');
  const popupRef = useNativeMenu<HTMLDivElement>();
  React.useLayoutEffect(() => {
    const rect = anchorRef.current?.getBoundingClientRect();
    if (!rect) return;
    const below = window.innerHeight - rect.bottom - 88; // the bottom toolbar floats over the page: clear it
    if (below < MENU_MAX_HEIGHT + 16 && rect.top > below) setSide('top');
  }, [anchorRef]);

  return (
    <Combobox.Portal>
      <Combobox.Positioner
        anchor={anchorRef}
        align={align}
        side={side}
        collisionAvoidance={{ side: 'none', align: 'shift' }}
        className="z-500 outline-none"
        sideOffset={sideOffset}
      >
        <Combobox.Popup
          ref={popupRef}
          className={cn(
            'z-500 max-h-[min(340px,var(--available-height))] w-[300px] scroll-py-1 overflow-y-auto overscroll-contain',
            native ? 'native-menu' : 'rounded-lg border border-border/70 bg-popover p-1 text-popover-foreground shadow-lg',
            // A short fade only: no scale or slide, so the menu does not jump while you type.
            'transition-opacity duration-100 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 motion-reduce:transition-none',
            className
          )}
          {...props}
        >
          <Combobox.List>{props.children}</Combobox.List>
        </Combobox.Popup>
      </Combobox.Positioner>
    </Combobox.Portal>
  );
};

const comboboxItemVariants = cva(
  'relative flex h-8 select-none items-center rounded-md px-1.5 text-foreground text-sm outline-none [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    defaultVariants: {
      interactive: true,
    },
    variants: {
      interactive: {
        false: '',
        true: 'cursor-pointer hover:bg-accent hover:text-accent-foreground data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[active-item=true]:bg-accent data-[active-item=true]:text-accent-foreground',
      },
    },
  }
);


function InlineComboboxItem({
  className,
  focusEditor = true,
  native = false,
  onClick,
  ...props
}: React.ComponentProps<typeof Combobox.Item> & { value: InlineComboboxOption; focusEditor?: boolean; native?: boolean }) {
  const { removeInput } = React.useContext(InlineComboboxContext);
  const editor = useEditorRef();

  return (
    <Combobox.Item
      className={cn(native ? 'native-menu-row relative flex cursor-default select-none items-center outline-none [&_svg]:shrink-0' : comboboxItemVariants(), className)}
      onClick={(event) => {
        removeInput(focusEditor);
        onClick?.(event);
        if (focusEditor) restoreEditorFocus(editor);
      }}
      {...props}
    />
  );
}

const InlineComboboxEmpty = ({
  children,
  className,
}: React.HTMLAttributes<HTMLDivElement>) => {
  return (
    <Combobox.Empty
      className={cn(comboboxItemVariants({ interactive: false }), className)}
    >
      {children}
    </Combobox.Empty>
  );
};

function InlineComboboxGroup({
  className,
  ...props
}: React.ComponentProps<typeof Combobox.Group>) {
  return (
    <Combobox.Group
      {...props}
      className={cn(
        'hidden pb-1 [&:has([role=option])]:block',
        className
      )}
    />
  );
}

function InlineComboboxGroupLabel({
  className,
  ...props
}: React.ComponentProps<typeof Combobox.GroupLabel>) {
  return (
    <Combobox.GroupLabel
      {...props}
      className={cn(
        'px-1.5 pt-1.5 pb-1 font-medium text-muted-foreground text-xs',
        className
      )}
    />
  );
}

export {
  InlineCombobox,
  InlineComboboxContent,
  InlineComboboxEmpty,
  InlineComboboxGroup,
  InlineComboboxGroupLabel,
  InlineComboboxInput,
  InlineComboboxItem,
};
