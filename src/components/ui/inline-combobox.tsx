'use client';

import * as React from 'react';

import type { PointRef, TElement } from 'platejs';

import { Combobox } from '@base-ui/react/combobox';
import { filterWords } from '@platejs/combobox';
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

type FilterFn = (
  item: { value: string; group?: string; keywords?: string[]; label?: string },
  search: string
) => boolean;

type InlineComboboxContextValue = {
  anchorRef: React.RefObject<HTMLSpanElement | null>;
  cancelInput: UseComboboxInputResult['cancelInput'];
  filter: FilterFn | false;
  inputProps: UseComboboxInputResult['props'];
  inputRef: React.RefObject<HTMLInputElement | null>;
  removeInput: UseComboboxInputResult['removeInput'];
  search: string;
  showTrigger: boolean;
  trigger: string;
  visibleItemCount: number;
};

const InlineComboboxContext = React.createContext<InlineComboboxContextValue>(
  null as unknown as InlineComboboxContextValue
);

const defaultFilter: FilterFn = (
  { group, keywords = [], label, value },
  search
) => {
  const uniqueTerms = new Set(
    [value, ...keywords, group, label].filter(Boolean)
  );

  return Array.from(uniqueTerms).some((keyword) =>
    filterWords(keyword!, search)
  );
};

type InlineComboboxProps = {
  children: React.ReactNode;
  element: TElement;
  trigger: string;
  filter?: FilterFn | false;
  hideWhenNoValue?: boolean;
  showTrigger?: boolean;
  value?: string;
  setValue?: (value: string) => void;
};

type InlineComboboxItemMetadata = {
  group?: string;
  keywords?: string[];
  label?: string;
  value: string;
};

type InlineComboboxItemProps =
  React.ComponentProps<typeof Combobox.Item> &
  InlineComboboxItemMetadata & {
    focusEditor?: boolean;
  };

type InlineComboboxChildCollection = {
  hasEmpty: boolean;
  items: InlineComboboxItemMetadata[];
};

/**
 * Base UI can filter a static `items` collection before it mounts the popup.
 * Inline combobox callers provide their options as JSX, so collect the option
 * metadata from that JSX and use the same predicate for the rendered items.
 * This keeps the popup's lifecycle deterministic while retaining the rich
 * labels/keywords used by Plate's slash menu.
 */
function collectInlineComboboxChildren(
  children: React.ReactNode,
  collection: InlineComboboxChildCollection = { hasEmpty: false, items: [] }
): InlineComboboxChildCollection {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;

    if (child.type === InlineComboboxItem) {
      const props = child.props as InlineComboboxItemProps;
      collection.items.push({
        group: props.group,
        keywords: props.keywords,
        label: props.label,
        value: props.value,
      });
    } else if (child.type === InlineComboboxEmpty) {
      collection.hasEmpty = true;
    }

    const nestedChildren = (child.props as { children?: React.ReactNode })
      .children;
    if (nestedChildren) {
      collectInlineComboboxChildren(nestedChildren, collection);
    }
  });

  return collection;
}

const InlineCombobox = ({
  children,
  element,
  filter = defaultFilter,
  hideWhenNoValue = false,
  setValue: setValueProp,
  showTrigger = true,
  trigger,
  value: valueProp,
}: InlineComboboxProps) => {
  const editor = useEditorRef();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const anchorRef = React.useRef<HTMLSpanElement>(null);
  const cursorState = useHTMLInputCursorState(inputRef);

  const [valueState, setValueState] = React.useState('');
  const hasValueProp = valueProp !== undefined;
  const value = hasValueProp ? valueProp : valueState;

  const setValue = React.useCallback(
    (newValue: string) => {
      setValueProp?.(newValue);

      if (!hasValueProp) {
        setValueState(newValue);
      }
    },
    [setValueProp, hasValueProp]
  );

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

  const { hasEmpty, items } = React.useMemo(
    () => collectInlineComboboxChildren(children),
    [children]
  );
  const itemMetadata = React.useMemo(
    () => new Map(items.map((item) => [item.value, item])),
    [items]
  );
  const rootFilter = React.useCallback(
    (item: string, search: string) => {
      if (filter === false) return true;

      return filter(
        itemMetadata.get(item) ?? { value: item },
        search
      );
    },
    [filter, itemMetadata]
  );
  const visibleItemCount = React.useMemo(
    () => items.filter((item) => rootFilter(item.value, value)).length,
    [items, rootFilter, value]
  );

  // Nothing matches and the query now holds a space: this is prose that
  // happens to start with the trigger, so hand it back to the document.
  const isProse = visibleItemCount === 0 && /\s/.test(value);
  React.useEffect(() => {
    if (isProse) cancelInput('manual', true);
  }, [isProse, cancelInput]);

  const contextValue: InlineComboboxContextValue = React.useMemo(
    () => ({
      anchorRef,
      cancelInput,
      filter,
      inputProps,
      inputRef,
      removeInput,
      search: value,
      showTrigger,
      trigger,
      visibleItemCount,
    }),
    [
      anchorRef,
      cancelInput,
      trigger,
      showTrigger,
      filter,
      inputRef,
      inputProps,
      removeInput,
      value,
      visibleItemCount,
    ]
  );

  const open =
    (items.length > 0 || hasEmpty) &&
    (!hideWhenNoValue || value.length > 0);

  return (
    <span contentEditable={false}>
      <Combobox.Root
        items={items.map((item) => item.value)}
        inputValue={value}
        onInputValueChange={setValue}
        open={open}
        filter={rootFilter}
        itemToStringLabel={(item) => itemMetadata.get(item)?.label ?? item}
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
};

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
    showTrigger,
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
      <span ref={anchorRef}>{showTrigger && trigger}</span>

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
  group,
  keywords,
  label,
  native = false,
  onClick,
  ...props
}: InlineComboboxItemProps & Required<Pick<InlineComboboxItemProps, 'value'>> & { native?: boolean }) {
  const { filter, removeInput, search } = React.useContext(InlineComboboxContext);
  const editor = useEditorRef();
  const value = props.value;

  const visible = React.useMemo(
    () =>
      !filter || filter({ group, keywords, label, value }, search as string),
    [filter, group, keywords, label, value, search]
  );

  if (!visible) return null;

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
  const { visibleItemCount } = React.useContext(InlineComboboxContext);

  if (visibleItemCount > 0) return null;

  return (
    <div
      className={cn(comboboxItemVariants({ interactive: false }), className)}
    >
      {children}
    </div>
  );
};

const InlineComboboxRow = Combobox.Row;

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
  InlineComboboxRow,
};
