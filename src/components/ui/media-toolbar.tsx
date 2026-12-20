'use client';

import * as React from 'react';

import type { WithRequiredKey } from 'platejs';

import {
  FloatingMedia as FloatingMediaPrimitive,
  FloatingMediaStore,
  useFloatingMediaValue,
  useImagePreviewValue,
} from '@platejs/media/react';
import { cva } from 'class-variance-authority';
import {
  useEditorRef,
  useEditorSelector,
  useElement,
  useFocusedLast,
  useReadOnly,
  useRemoveNodeButton,
  useSelected,
} from 'platejs/react';

import { Button, buttonVariants } from '@/components/ui/plate/button';
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from '@/components/ui/plate/popover';
import { Separator } from '@/components/ui/separator';

import { CaptionButton } from './caption';
import { DeleteIcon, OpenLinkIcon } from './semantic-icons';

const inputVariants = cva(
  'flex h-[28px] w-full rounded-md border-none bg-transparent px-1.5 py-1 text-base placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-transparent md:text-sm'
);

export function MediaToolbar({
  children,
  plugin,
  allowEditLink = true,
  actions,
  hidden = false,
}: {
  children: React.ReactNode;
  plugin: WithRequiredKey;
  allowEditLink?: boolean;
  /** Extra buttons for this kind of media, shown before Caption. */
  actions?: React.ReactNode;
  /** Keep the toolbar closed, as while the block shows its own controls. */
  hidden?: boolean;
}) {
  const editor = useEditorRef();
  const readOnly = useReadOnly();
  const selected = useSelected();
  const isFocusedLast = useFocusedLast();
  const selectionCollapsed = useEditorSelector(
    (editor) => !editor.api.isExpanded(),
    []
  );
  const isImagePreviewOpen = useImagePreviewValue('isOpen', editor.id);
  const open =
    !hidden &&
    isFocusedLast &&
    !readOnly &&
    selected &&
    selectionCollapsed &&
    !isImagePreviewOpen;
  const isEditing = useFloatingMediaValue('isEditing');

  React.useEffect(() => {
    if ((!open || !allowEditLink) && isEditing) {
      FloatingMediaStore.set('isEditing', false);
    }
  }, [allowEditLink, isEditing, open]);

  const element = useElement();
  const { props: buttonProps } = useRemoveNodeButton({ element });

  return (
    <Popover open={open} modal={false}>
      {/* In the read-only print window this is the top-level block. Inline anchors ignore the paginator's top margin. */}
      <PopoverAnchor className="block">{children}</PopoverAnchor>

      <PopoverContent
        className="native-toolbar w-auto p-[3px]"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {allowEditLink && isEditing ? (
          <div className="flex w-[330px] flex-col">
            <div className="flex items-center">
              <div className="flex items-center pr-1 pl-2 text-muted-foreground">
                <OpenLinkIcon className="size-4" />
              </div>

              <FloatingMediaPrimitive.UrlInput
                className={inputVariants()}
                placeholder="Paste the embed link…"
                options={{ plugin }}
              />
            </div>
          </div>
        ) : (
          <div className="box-content flex items-center">
            {allowEditLink && (
              <FloatingMediaPrimitive.EditButton
                className={buttonVariants({ size: 'sm', variant: 'ghost' })}
              >
                Edit link
              </FloatingMediaPrimitive.EditButton>
            )}

            {actions}

            <CaptionButton size="sm" variant="ghost">
              Caption
            </CaptionButton>

            <Separator orientation="vertical" className="mx-1 h-6" />

            <Button size="sm" variant="ghost" {...buttonProps} aria-label="Delete media">
              <DeleteIcon />
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
