'use client';

import * as React from 'react';

import type { TFootnoteElement } from '@platejs/footnote';
import type { Path } from 'platejs';
import { sameDefinitionState } from '@/components/ui/footnote-definition-state';
import { CaretInside, useNavigationTarget } from '@/components/ui/footnote-hooks';
import { footnoteCalls } from '@underleaf/document-export/print/page-features/footnotes';
import { useStructureSelector } from '@/editor/document/structure';
import { FootnoteReferencePlugin } from '@platejs/footnote/react';
import {
  type PlateEditor,
  type PlateElementProps,
  PlateElement,
  useFocused,
  type useNavigationHighlight,
  usePath,
  useSelected,
} from 'platejs/react';

import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from '@/components/ui/plate/popover';
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
} from '@/components/ui/plate/command';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/plate/button';
import {
  InlineCombobox,
  InlineComboboxContent,
  InlineComboboxEmpty,
  InlineComboboxGroup,
  InlineComboboxInput,
  InlineComboboxItem,
} from '@/components/ui/inline-combobox';

const NUMERIC_FOOTNOTE_QUERY = /^\d+$/;

const getNavigationAttributes = (
  attributes: PlateElementProps<TFootnoteElement>['attributes'],
  navigationHighlight: ReturnType<typeof useNavigationHighlight>
) => ({
  ...attributes,
  'data-nav-cycle': navigationHighlight
    ? String(navigationHighlight.cycle)
    : undefined,
  'data-nav-highlight': navigationHighlight?.variant,
  'data-nav-pulse': navigationHighlight
    ? String(navigationHighlight.pulse)
    : undefined,
  'data-nav-target': navigationHighlight ? 'true' : undefined,
  style: {
    ...(attributes.style as React.CSSProperties | undefined),
    ['--plate-nav-feedback-duration' as const]: navigationHighlight
      ? `${navigationHighlight.duration}ms`
      : undefined,
  } as React.CSSProperties,
});

const getFootnotePreviewLabel = (text?: string) => {
  const normalized = text?.replace(/\s+/g, ' ').trim();

  if (!normalized) return 'Empty footnote';

  return normalized.length > 48
    ? `${normalized.slice(0, 45).trimEnd()}...`
    : normalized;
};

const getReferenceContextLabel = (
  editor: PlateEditor,
  path: Path,
  index: number
) => {
  const parentEntry = editor.api.parent(path);
  const fallback = `Reference ${index + 1}`;

  if (!parentEntry) return fallback;

  const text = editor.api.string(parentEntry[1]);
  const normalized = text.replace(/\s+/g, ' ').trim();

  if (!normalized) return fallback;

  return normalized.length > 56
    ? `${normalized.slice(0, 53).trimEnd()}...`
    : normalized;
};

export function FootnoteReferenceElement(
  props: PlateElementProps<TFootnoteElement>
) {
  const { editor, element } = props;
  const identifier = element.identifier ?? '';
  const footnoteApi = editor.getApi(FootnoteReferencePlugin).footnote;
  const footnoteTransforms = editor.getTransforms(
    FootnoteReferencePlugin
  ).footnote;
  const [hoverOpen, setHoverOpen] = React.useState(false);
  const focused = useFocused();
  const path = usePath();
  const navigationHighlight = useNavigationTarget(path);
  const fallbackResolved =
    identifier && footnoteApi ? footnoteApi.isResolved({ identifier }) : false;
  const fallbackPreviewText =
    identifier && footnoteApi
      ? footnoteApi.definitionText({ identifier })
      : undefined;
  // Read again on structure changes only; footnote definitions are never plain paragraphs.
  const livePreview = useStructureSelector(() => {
    if (!hoverOpen || !identifier) return null;

    return {
      isResolved: footnoteApi.isResolved({ identifier }),
      previewText: footnoteApi.definitionText({ identifier }),
    };
  }, [hoverOpen, identifier], { equalityFn: (a, b) => a?.isResolved === b?.isResolved && a?.previewText === b?.previewText });
  const isResolved = livePreview?.isResolved ?? fallbackResolved;
  const previewText = livePreview?.previewText ?? fallbackPreviewText;
  // Print numbers footnotes 1, 2, 3 in order of first call; a later call repeats its number.
  const callNumber = useStructureSelector((children) => footnoteCalls(children).numbers.get(identifier), [identifier]);
  const selected = useSelected();
  const [isSelectionInsideAtom, setSelectionInsideAtom] = React.useState(false);

  return (
    <PlateElement
      {...props}
      as="sup"
      className="group/footnote-ref"
      // Raised by position, not `vertical-align: super`: the number's button is an inline block, which super
      // lifts by its whole box and so sets the marker most of a line above its word.
      style={{ fontSize: '0.68em', lineHeight: 0, verticalAlign: 'baseline', position: 'relative', top: '-0.6em' }}
      attributes={{
        ...getNavigationAttributes(props.attributes, navigationHighlight),
        contentEditable: false,
        draggable: true,
      }}
    >
      {props.children}
      {selected && <CaretInside path={path} onChange={setSelectionInsideAtom} />}
      <HoverCard open={hoverOpen} onOpenChange={setHoverOpen} openDelay={150}>
        <HoverCardTrigger asChild>
          <button
            type="button"
            className={cn(
              'cursor-pointer rounded-xs focus:ring-2 focus:ring-ring focus:ring-offset-1 group-data-[nav-target=true]/footnote-ref:bg-(--color-highlight)',
              (selected && focused) || isSelectionInsideAtom
                ? 'ring-2 ring-ring ring-offset-1'
                : null
            )}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onMouseDown={(event) => {
              if (event.metaKey || event.ctrlKey) {
                event.preventDefault();
                event.stopPropagation();
                if (isResolved) {
                  footnoteTransforms.focusDefinition({ identifier });

                  return;
                }

                footnoteTransforms.createDefinition({ identifier });
              }
            }}
          >
            {callNumber ?? identifier}
          </button>
        </HoverCardTrigger>
        {previewText ? (
          <HoverCardContent className="w-80">
            <div className="space-y-1">
              <div className="text-muted-foreground text-sm leading-relaxed">
                {previewText}
              </div>
            </div>
          </HoverCardContent>
        ) : identifier ? (
          <HoverCardContent className="w-80">
            <div className="space-y-2">
              {isResolved ? (
                <div className="text-sm leading-relaxed">
                  No preview available.
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 rounded-xs px-2 text-2xs"
                  onMouseDown={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    footnoteTransforms.createDefinition({ identifier });
                    setHoverOpen(false);
                  }}
                >
                  Create definition for [^{identifier}]
                </Button>
              )}
            </div>
          </HoverCardContent>
        ) : null}
      </HoverCard>
    </PlateElement>
  );
}

/** Where `element` sits in `children` now: top level by identity, else the last rendered path. */
function currentPath(children: readonly unknown[], element: object, path: number[] | undefined): number[] | undefined {
  const index = children.indexOf(element);
  return index >= 0 ? [index] : path;
}

export function FootnoteDefinitionElement(
  props: PlateElementProps<TFootnoteElement>
) {
  const { editor, element } = props;
  const identifier = element.identifier ?? '';
  const footnoteApi = editor.getApi(FootnoteReferencePlugin).footnote;
  const footnoteTransforms = editor.getTransforms(
    FootnoteReferencePlugin
  ).footnote;
  const path = usePath();
  const [referencePickerOpen, setReferencePickerOpen] = React.useState(false);
  // The labels quote each reference's paragraph: read only while the picker is open.
  const definitionState = useStructureSelector((children) => {
    // The path from the last render is stale once a block is added or removed
    // above this definition: read the duplicate state at where it is now, or
    // definitions after an Enter flash as duplicates for one frame.
    const at = currentPath(children, element, path);
    const isDuplicateDefinition =
      !!at && !!footnoteApi.isDuplicateDefinition?.({ path: at });
    const referenceItems =
      !isDuplicateDefinition && identifier
        ? footnoteApi
            .references({ identifier })
            .map((entry, index) => ({
              index,
              label: referencePickerOpen ? getReferenceContextLabel(editor, entry[1], index) : '',
            }))
        : [];

    return {
      duplicateReplacementIdentifier: isDuplicateDefinition
        ? footnoteApi.nextId?.()
        : undefined,
      isDuplicateDefinition,
      path: at,
      referenceItems,
    };
  }, [identifier, element, path, referencePickerOpen], { equalityFn: sameDefinitionState });
  const navigationHighlight = useNavigationTarget(definitionState?.path);
  const footnoteNumber = useStructureSelector((children) => footnoteCalls(children).numbers.get(identifier), [identifier]);
  const isDuplicateDefinition = !!definitionState?.isDuplicateDefinition;
  const duplicateReplacementIdentifier =
    definitionState?.duplicateReplacementIdentifier;
  const referenceItems = definitionState?.referenceItems ?? [];
  const hasMultipleReferences = referenceItems.length > 1;

  return (
    <PlateElement
      {...props}
      className={cn(
        'mt-1.5 flex items-start gap-1.5 data-[nav-target=true]:rounded-md data-[nav-target=true]:bg-(--color-highlight)',
        isDuplicateDefinition &&
          'rounded-md border border-amber-500/30 bg-amber-500/5 px-2 py-2',
        // A note nothing calls stays editable here but is left out of the PDF.
        footnoteNumber === undefined && 'ul-footnote-unused'
      )}
      attributes={getNavigationAttributes(
        props.attributes,
        navigationHighlight
      )}
    >
      <div contentEditable={false}>
        {isDuplicateDefinition ? (
          <div className="min-w-3 text-amber-700 text-xs tabular-nums">
            {identifier}
          </div>
        ) : (
          <Popover
            open={referencePickerOpen}
            onOpenChange={setReferencePickerOpen}
          >
            <PopoverAnchor asChild>
              <button
                type="button"
                aria-expanded={
                  hasMultipleReferences ? referencePickerOpen : undefined
                }
                aria-haspopup={hasMultipleReferences ? 'dialog' : undefined}
                aria-label={`Back to reference ${identifier}`}
                className="min-w-3 cursor-pointer rounded-xs text-muted-foreground text-xs tabular-nums underline-offset-2 hover:text-foreground focus:ring-2 focus:ring-ring focus:ring-offset-1"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();

                  if (hasMultipleReferences) {
                    setReferencePickerOpen((open) => !open);

                    return;
                  }

                  footnoteTransforms.focusReference({ identifier });
                }}
                onMouseDown={(event) => event.preventDefault()}
              >
                {footnoteNumber ?? identifier}
              </button>
            </PopoverAnchor>

            {hasMultipleReferences && referencePickerOpen ? (
              <PopoverContent
                className="w-72 p-0"
                align="start"
                sideOffset={8}
                onCloseAutoFocus={(event) => event.preventDefault()}
                onOpenAutoFocus={(event) => event.preventDefault()}
              >
                <Command>
                  <CommandList>
                    <CommandGroup>
                      {referenceItems.map(
                        (item: { index: number; label: string }) => (
                          <CommandItem
                            key={`${identifier}-${item.index}`}
                            className="cursor-pointer gap-2"
                            onMouseDown={(event) => event.preventDefault()}
                            onSelect={() => {
                              setReferencePickerOpen(false);
                              footnoteTransforms.focusReference({
                                identifier,
                                index: item.index,
                              });
                            }}
                          >
                            <span className="font-mono text-muted-foreground text-xs">
                              {item.index + 1}
                            </span>
                            <span className="truncate">{item.label}</span>
                          </CommandItem>
                        )
                      )}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            ) : null}
          </Popover>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {isDuplicateDefinition ? (
          <div
            contentEditable={false}
            data-underleaf-ui
            className="mb-2 flex flex-wrap items-center gap-2"
          >
            {duplicateReplacementIdentifier && path ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-ul-hint=""
                className="h-6 rounded-xs border-amber-500/40 px-2 text-2xs text-amber-700 hover:bg-amber-500/10 hover:text-amber-800"
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                }}
                onMouseDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  footnoteTransforms.normalizeDuplicateDefinition({
                    identifier: duplicateReplacementIdentifier,
                    path,
                  });
                }}
              >
                Renumber to [^{duplicateReplacementIdentifier}]
              </Button>
            ) : null}
          </div>
        ) : null}
        {props.children}
      </div>
    </PlateElement>
  );
}

export function FootnoteInputElement(props: PlateElementProps) {
  const { editor, element } = props;
  const [search, setSearch] = React.useState('');
  const footnoteApi = editor.getApi(FootnoteReferencePlugin).footnote;
  const insertTransforms = editor.getTransforms(FootnoteReferencePlugin).insert;

  const identifiers = footnoteApi.identifiers?.() ?? [];
  const nextIdentifier = footnoteApi.nextId?.() ?? '1';
  const query = search.trim();
  const numericQuery = NUMERIC_FOOTNOTE_QUERY.test(query) ? query : '';
  const proposedIdentifier = numericQuery || nextIdentifier;
  const showCreateOption = !identifiers.includes(proposedIdentifier);

  const filteredIdentifiers = identifiers.filter((identifier: string) => {
    if (!query) return true;

    const preview = footnoteApi.definitionText?.({ identifier }) ?? '';

    return (
      identifier.includes(query) ||
      preview.toLowerCase().includes(query.toLowerCase())
    );
  });

  const insertSelectedFootnote = React.useCallback(
    (identifier: string) => {
      const before = editor.selection && editor.api.before(editor.selection);

      if (before) {
        const range = editor.api.range(before, editor.selection);

        if (range && editor.api.string(range) === '[') {
          editor.tf.deleteBackward('character');
        }
      }

      insertTransforms.footnote({
        focusDefinition: false,
        identifier,
      });
    },
    [editor, insertTransforms]
  );

  return (
    <PlateElement {...props} as="span">
      <InlineCombobox
        value={search}
        element={element}
        filter={false}
        setValue={setSearch}
        trigger="^"
      >
        <InlineComboboxInput className="min-w-[1ch]" />

        <InlineComboboxContent className="my-1.5 w-72">
          {showCreateOption || filteredIdentifiers.length > 0 ? null : (
            <InlineComboboxEmpty>No footnotes</InlineComboboxEmpty>
          )}

          <InlineComboboxGroup>
            {showCreateOption && (!query || numericQuery) ? (
              <InlineComboboxItem
                value={`new-${proposedIdentifier}`}
                onClick={() => insertSelectedFootnote(proposedIdentifier)}
              >
                <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
                  <span className="font-mono text-muted-foreground">
                    [^{proposedIdentifier}]
                  </span>
                  <span className="truncate">: New footnote...</span>
                </span>
              </InlineComboboxItem>
            ) : null}

            {filteredIdentifiers.map((identifier: string) => (
              <InlineComboboxItem
                key={identifier}
                value={`footnote-${identifier}`}
                onClick={() => insertSelectedFootnote(identifier)}
              >
                <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
                  <span className="font-mono text-muted-foreground">
                    [^{identifier}]
                  </span>
                  <span className="truncate">
                    :{' '}
                    {getFootnotePreviewLabel(
                      footnoteApi.definitionText?.({ identifier })
                    )}
                  </span>
                </span>
              </InlineComboboxItem>
            ))}
          </InlineComboboxGroup>
        </InlineComboboxContent>
      </InlineCombobox>

      {props.children}
    </PlateElement>
  );
}
