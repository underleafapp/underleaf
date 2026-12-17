'use client';

import * as React from 'react';

import type { TLinkElement } from 'platejs';

import {
  type UseVirtualFloatingOptions,
  flip,
  offset,
} from '@platejs/floating';
import { getLinkAttributes, validateUrl } from '@platejs/link';
import {
  type LinkFloatingToolbarState,
  FloatingLinkUrlInput,
  useFloatingLinkEdit,
  useFloatingLinkEditState,
  useFloatingLinkInsert,
  useFloatingLinkInsertState,
} from '@platejs/link/react';
import { cva } from 'class-variance-authority';
import { ExternalLink, Link, Text, Unlink } from "@/components/ui/icons";
import { KEYS } from 'platejs';
import {
  useEditorRef,
  useEditorSelection,
  useFormInputProps,
  usePluginOption,
} from 'platejs/react';

import { buttonVariants } from '@/components/ui/plate/button';
import { Separator } from '@/components/ui/separator';
import { linkDestination } from '@/lib/link-destination';
import { confirmAction } from '@/lib/native-ui';

const popoverVariants = cva(
  'z-50 w-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md outline-hidden'
);

const inputVariants = cva(
  'flex h-[28px] w-full rounded-md border-none bg-transparent px-1.5 py-1 text-base placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-transparent md:text-sm'
);

export function LinkFloatingToolbar({
  state,
}: {
  state?: LinkFloatingToolbarState;
}) {
  const editor = useEditorRef();
  const [urlError, setUrlError] = React.useState(false);
  const errorId = React.useId();
  const activeCommentId = usePluginOption({ key: KEYS.comment }, 'activeId');
  const activeSuggestionId = usePluginOption(
    { key: KEYS.suggestion },
    'activeId'
  );

  const floatingOptions: UseVirtualFloatingOptions = React.useMemo(
    () => ({
      middleware: [
        offset(8),
        flip({
          fallbackPlacements: ['bottom-end', 'top-start', 'top-end'],
          padding: 12,
        }),
      ],
      placement:
        activeSuggestionId || activeCommentId ? 'top-start' : 'bottom-start',
    }),
    [activeCommentId, activeSuggestionId]
  );

  const insertState = useFloatingLinkInsertState({
    ...state,
    floatingOptions: {
      ...floatingOptions,
      ...state?.floatingOptions,
    },
  });
  const {
    hidden,
    props: insertProps,
    ref: insertRef,
    textInputProps,
  } = useFloatingLinkInsert(insertState);

  const editState = useFloatingLinkEditState({
    ...state,
    floatingOptions: {
      ...floatingOptions,
      ...state?.floatingOptions,
    },
  });
  const {
    editButtonProps,
    props: editProps,
    ref: editRef,
    unlinkButtonProps,
  } = useFloatingLinkEdit(editState);
  const inputProps = useFormInputProps({
    preventDefaultOnEnterKeydown: true,
  });

  if (hidden) return null;

  const input = (
    <div className="flex w-[330px] max-w-[calc(100vw-32px)] flex-col" {...inputProps}
      onChangeCapture={() => setUrlError(false)}
      onKeyDownCapture={(event) => {
        if (event.key !== 'Enter') return;
        const url = event.currentTarget.querySelector<HTMLInputElement>('input[placeholder="Paste link"]')?.value ?? '';
        if (!validateUrl(editor, url)) {
          event.preventDefault();
          event.stopPropagation();
          setUrlError(true);
        }
      }}>
      <div className="flex items-center">
        <div className="flex items-center pr-1 pl-2 text-muted-foreground">
          <Link className="size-4" />
        </div>

        <FloatingLinkUrlInput
          className={inputVariants()}
          placeholder="Paste link"
          aria-label="Link URL"
          aria-invalid={urlError || undefined}
          aria-describedby={urlError ? errorId : undefined}
          data-plate-focus
        />
      </div>
      {urlError && <p id={errorId} role="alert" className="px-2 py-1 text-xs text-destructive">Enter a valid link, such as https://example.com.</p>}
      <Separator className="my-1" />
      <div className="flex items-center">
        <div className="flex items-center pr-1 pl-2 text-muted-foreground">
          <Text className="size-4" />
        </div>
        <input
          className={inputVariants()}
          placeholder="Text to display"
          data-plate-focus
          {...textInputProps}
        />
      </div>
    </div>
  );

  const editContent = editState.isEditing ? (
    input
  ) : (
    <div className="box-content flex items-center">
      <LinkAddress />
      <button
        className={buttonVariants({ size: 'sm', variant: 'ghost' })}
        type="button"
        {...editButtonProps}
      >
        Edit link
      </button>

      <Separator orientation="vertical" />

      <LinkOpenButton />

      <Separator orientation="vertical" />

      <button
        className={buttonVariants({
          size: 'sm',
          variant: 'ghost',
        })}
        type="button"
        aria-label="Remove link"
        {...unlinkButtonProps}
      >
        <Unlink width={18} />
      </button>
    </div>
  );

  return (
    <>
      <div ref={insertRef} className={popoverVariants()} {...insertProps}>
        {input}
      </div>

      <div ref={editRef} className={popoverVariants()} {...editProps}>
        {editContent}
      </div>
    </>
  );
}

function useLinkAttributes() {
  const editor = useEditorRef();
  const selection = useEditorSelection();
  return React.useMemo(
    () => {
      const entry = editor.api.node<TLinkElement>({
        match: { type: editor.getType(KEYS.link) },
      });
      if (!entry) {
        return {};
      }
      const [element] = entry;
      return getLinkAttributes(editor, element);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editor, selection]
  );
}

/** Where the link goes, so a look-alike address or one hiding a user name is seen before it is opened. */
function LinkAddress() {
  const attributes = useLinkAttributes() as { href?: string };
  const destination = linkDestination(attributes.href);
  if (!destination) return null;
  return (
    <span
      className={'max-w-56 truncate px-2 text-xs ' + (destination.warning ? 'text-destructive' : 'text-muted-foreground')}
      title={destination.warning ? `${destination.warning} ${destination.shown}` : destination.shown}
    >
      {destination.shown}
    </span>
  );
}

function LinkOpenButton() {
  const attributes = useLinkAttributes() as { href?: string };
  const destination = linkDestination(attributes.href);

  return (
    <a
      {...attributes}
      onClick={(event) => {
        if (!destination?.warning || !attributes.href) return;
        // A look-alike address or one hiding a user name opens only once the person has seen where it goes.
        event.preventDefault();
        const href = attributes.href;
        void confirmAction({ title: 'Open this link?', message: `${destination.warning}\n\n${destination.shown}`, confirm: 'Open' }).then((ok) => {
          if (ok) window.open(href, '_blank', 'noopener,noreferrer');
        });
      }}
      className={buttonVariants({
        size: 'sm',
        variant: 'ghost',
      })}
      onMouseOver={(e) => {
        e.stopPropagation();
      }}
      aria-label="Open link in a new tab"
      target="_blank"
    >
      <ExternalLink width={18} />
    </a>
  );
}
