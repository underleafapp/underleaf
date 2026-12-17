'use client';

import { useStructureSelector } from '@/editor/document/structure';
import * as React from 'react';
import TextareaAutosize, {
  type TextareaAutosizeProps,
} from 'react-textarea-autosize';

import type { TEquationElement } from 'platejs';
import type { PlateElementProps } from 'platejs/react';

import { useEquationInput } from '@platejs/math/react';
import { useEquationPreview } from './use-equation-preview';
import { CornerDownLeftIcon, RadicalIcon } from "@/components/ui/icons";
import {
  createPrimitiveComponent,
  PlateElement,
  useEditorRef,
  useEditorSelector,
  useElement,
  useReadOnly,
  useSelected,
} from 'platejs/react';

import { Button } from '@/components/ui/plate/button';
import { Switch } from '@/components/ui/switch';
import { useDocumentStore } from '@/editor/document/store';
import { numberingFor } from '@/editor/features/references/numbering';
import { mediaCaptionText } from '@underleaf/document-export/media-caption';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/plate/popover';
import { cn } from '@/lib/utils';
import { inlineSuggestionVariants } from '@/lib/plate/suggestion';

export function EquationElement(props: PlateElementProps<TEquationElement>) {
  const selected = useSelected();
  const [open, setOpen] = React.useState(selected);
  const katexRef = React.useRef<HTMLDivElement | null>(null);
  const texExpression =
    typeof props.element.texExpression === 'string'
      ? props.element.texExpression
      : '';
  const lineBreakBadge = (
    props as PlateElementProps<TEquationElement> & {
      lineBreakBadge?: React.ReactNode;
    }
  ).lineBreakBadge;

  useEquationPreview(katexRef, texExpression, true);
  const number = useEquationNumber(typeof props.element.id === 'string' ? props.element.id : undefined);
  const caption = mediaCaptionText((props.element as { caption?: unknown }).caption);

  return (
    <PlateElement className="my-1" {...props}>
      <Popover open={open} onOpenChange={setOpen} modal={false}>
        <PopoverTrigger asChild>
          <div
            className={cn(
              'group flex cursor-pointer select-none items-center justify-center rounded-sm hover:bg-primary/10 data-[selected=true]:bg-primary/10',
              texExpression.length === 0
                ? 'bg-muted p-3 pr-9'
                : 'p-0'
            )}
            data-selected={selected}
            contentEditable={false}
            role="button"
          >
            {texExpression.length > 0 ? (
              <>
                {/* The number sits at the right margin, as in the PDF; a hidden twin on the left keeps the math centered. */}
                {number && <span aria-hidden="true" className="ul-equation-number invisible">{number}</span>}
                <span ref={katexRef} className="ul-equation-body block min-w-0 flex-1 [&_.katex-display]:w-full" />
                {number && <span className="ul-equation-number">{number}</span>}
              </>
            ) : (
              <div data-underleaf-ui className="flex h-7 w-full items-center gap-2 whitespace-nowrap text-muted-foreground text-sm">
                <RadicalIcon className="size-6 text-muted-foreground/80" />
                <div>Add a TeX equation</div>
              </div>
            )}
            {lineBreakBadge}
          </div>
        </PopoverTrigger>

        <EquationPopoverContent
          open={open}
          placeholder={
            'f(x) = \\begin{cases}\n  x^2, &\\quad x > 0 \\\\\n  0, &\\quad x = 0 \\\\\n  -x^2, &\\quad x < 0\n\\end{cases}'
          }
          isInline={false}
          setOpen={setOpen}
        />
      </Popover>
      {caption && <div contentEditable={false} className="ul-equation-caption select-none">{caption}</div>}

      {props.children}
    </PlateElement>
  );
}

/** "(3)", as print numbers this display equation; nothing while unnumbered. */
function useEquationNumber(id: string | undefined): string | undefined {
  const publishing = useDocumentStore((state) => state.publishing);
  return useStructureSelector((children) => {
    const target = id ? numberingFor(children, publishing).byId.get(id) : undefined;
    return target && !target.provisional ? target.numberLabel : undefined;
  }, [publishing, id]);
}

/**
 * Opens the inline equation's popover when a collapsed caret enters it. Mounted only while the
 * equation is selected, so a long document does not run a selector per equation on every key.
 */
function OpenWhenCaretEnters({ onOpen }: { onOpen: () => void }) {
  const isCollapsed = useEditorSelector((editor) => editor.api.isCollapsed(), []);
  React.useEffect(() => {
    if (isCollapsed) onOpen();
  }, [isCollapsed]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export function InlineEquationElement(
  props: PlateElementProps<TEquationElement>
) {
  const texExpression =
    typeof props.element.texExpression === 'string'
      ? props.element.texExpression
      : '';
  const katexRef = React.useRef<HTMLDivElement | null>(null);
  const selected = useSelected();
  const [open, setOpen] = React.useState(false);

  useEquationPreview(katexRef, texExpression, false);

  return (
    <PlateElement
      {...props}
      as="span"
      className={cn(
        'inline-block select-none rounded-sm [&_.katex-display]:my-0!'
      )}
    >
      {selected && <OpenWhenCaretEnters onOpen={() => setOpen(true)} />}
      <Popover open={open} onOpenChange={setOpen} modal={false}>
        <PopoverTrigger asChild>
          <span
            className={cn(
              'after:-top-0.5 after:-left-1 after:absolute after:inset-0 after:z-1 after:h-[calc(100%)+4px] after:w-[calc(100%+8px)] after:rounded-sm after:content-[""]',
              texExpression.length === 0 && 'h-6',
              inlineSuggestionVariants(),
              ((texExpression.length > 0 && open) || selected) &&
                'after:bg-brand/15',
              texExpression.length === 0 &&
                'text-muted-foreground after:bg-neutral-500/10'
            )}
            contentEditable={false}
          >
            <span
              ref={katexRef}
              className={cn(
                // Set in the line as print sets it: the text's own font size and line height.
                texExpression.length === 0 && 'hidden'
              )}
            />
            {texExpression.length === 0 && (
              <span>
                <RadicalIcon className="mr-1 inline-block h-[19px] w-4 py-[1.5px] align-text-bottom" />
                New equation
              </span>
            )}
          </span>
        </PopoverTrigger>

        <EquationPopoverContent
          className="my-auto"
          open={open}
          placeholder="E = mc^2"
          setOpen={setOpen}
          isInline
        />
      </Popover>

      {props.children}
    </PlateElement>
  );
}

const EquationInput = createPrimitiveComponent(TextareaAutosize)({
  propsHook: useEquationInput,
});

const EquationPopoverContent = ({
  className,
  isInline,
  open,
  setOpen,
  ...props
}: {
  isInline: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
} & TextareaAutosizeProps) => {
  const editor = useEditorRef();
  const readOnly = useReadOnly();
  const element = useElement<TEquationElement>();

  if (readOnly) return null;

  const onClose = () => {
    setOpen(false);

    // An inline equation left empty (the button, then Escape or Done) is not kept as a blank one.
    const path = editor.api.findPath(element);
    const current = path ? editor.api.node<TEquationElement>(path)?.[0] : undefined;
    if (isInline && path && current && !current.texExpression?.trim()) {
      editor.tf.removeNodes({ at: path });
      editor.tf.focus();
      return;
    }
    // The caret goes back to the page just after the equation, so typing carries on.
    editor.tf.select(element, { focus: true, next: true });
  };

  return (
    <PopoverContent
      className="flex flex-col gap-2"
      onEscapeKeyDown={(e) => {
        e.preventDefault();
        onClose();
      }}
      contentEditable={false}
    >
      <div className="flex gap-2">
        <EquationInput
          className={cn('max-h-[50vh] grow resize-none p-2 text-sm', className)}
          state={{ isInline, open, onClose }}
          autoFocus
          {...props}
        />

        <Button variant="secondary" className="px-3" onClick={onClose}>
          Done <CornerDownLeftIcon className="size-3.5" />
        </Button>
      </div>
      {!isInline && <EquationNumberingSwitch />}
    </PopoverContent>
  );
};

/** Display equations are numbered (1), (2), … across the whole document; the switch lives where equations are written. */
function EquationNumberingSwitch() {
  const numbered = useDocumentStore((state) => state.publishing.equationNumbering !== false);
  const setPublishing = useDocumentStore((state) => state.setPublishing);
  return (
    <div className="flex items-center justify-between gap-3 px-1 text-xs text-muted-foreground">
      <label htmlFor="equation-numbering">Number equations in this document</label>
      <Switch
        id="equation-numbering"
        aria-label="Number equations in this document"
        checked={numbered}
        onCheckedChange={(on) => setPublishing((previous) => {
          const next = { ...previous };
          if (on) delete next.equationNumbering;
          else next.equationNumbering = false;
          return next;
        })}
      />
    </div>
  );
}
