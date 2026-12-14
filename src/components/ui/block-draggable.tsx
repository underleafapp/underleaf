'use client';

import * as React from 'react';

import { DndPlugin, useDraggable, useDropLine } from '@platejs/dnd';
import { expandListItemsWithChildren } from '@platejs/list';
import { BlockMenuPlugin, BlockSelectionPlugin } from '@platejs/selection/react';
import { DotsSixVerticalIcon } from '@phosphor-icons/react';
import { Plus } from "@/components/ui/icons";
import { type TElement, getPluginByType, isType, KEYS, PathApi } from 'platejs';
import {
  type PlateEditor,
  type PlateElementProps,
  type RenderNodeWrapper,
  MemoizedChildren,
  useEditorRef,
  useElement,
  usePluginOption,
} from 'platejs/react';

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/plate/tooltip';
import { cn } from '@/lib/utils';

import { BlockSelection } from './block-selection';
import { useLingeringHover } from './use-lingering-hover';

// A page break is the edge of a page, not a block: it gets no handle.
const UNDRAGGABLE_KEYS = [KEYS.column, KEYS.tr, KEYS.td, KEYS.th, 'pagebreak'];

export const BlockDraggable: RenderNodeWrapper = (props) => {
  const { editor, element, path } = props;

  const enabled = React.useMemo(() => {
    if (editor.dom.readOnly) return false;

    if (path.length === 1 && !isType(editor, element, UNDRAGGABLE_KEYS)) {
      return true;
    }
    if (path.length === 3 && !isType(editor, element, UNDRAGGABLE_KEYS)) {
      const block = editor.api.some({
        at: path,
        match: {
          type: editor.getType(KEYS.column),
        },
      });

      if (block) {
        return true;
      }
    }
    if (path.length === 4 && !isType(editor, element, UNDRAGGABLE_KEYS)) {
      const block = editor.api.some({
        at: path,
        match: {
          type: editor.getType(KEYS.table),
        },
      });

      if (block) {
        return true;
      }
    }

    return false;
  }, [editor, element, path]);

  if (!enabled) return;

  return (props) => <Draggable {...props} />;
};

function Draggable(props: PlateElementProps) {
  const { children, editor, element, path } = props;
  const blockSelectionApi = editor.getApi(BlockSelectionPlugin).blockSelection;

  const { isAboutToDrag, isDragging, nodeRef, previewRef, handleRef } =
    useDraggable({
      element,
      onDropHandler: (_, { dragItem }) => {
        const id = (dragItem as { id?: string[] | string })?.id;

        if (id && blockSelectionApi) {
          blockSelectionApi.add(id);
        }
        resetPreview();
      },
    });

  const isInColumn = path.length === 3;
  const isInTable = path.length === 4;

  const [previewTop, setPreviewTop] = React.useState(0);

  const resetPreview = () => {
    previewRef.current?.replaceChildren();
    previewRef.current?.classList.add('hidden');
  };

  // clear up virtual multiple preview when drag end
  React.useEffect(() => {
    if (!isDragging) resetPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDragging]);

  React.useEffect(() => {
    if (isAboutToDrag) previewRef.current?.classList.remove('opacity-0');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAboutToDrag]);

  const [dragButtonTop, setDragButtonTop] = React.useState(0);

  // Handles drawn only under the pointer: hundreds of hidden ones slowed every frame in a long document.
  const hover = useLingeringHover();
  const showGutter = !isInTable && (hover.hovered || isDragging || isAboutToDrag);

  return (
    <div
      className={cn(
        (showGutter || isDragging) && 'relative',
        isDragging && 'opacity-50',
        getPluginByType(editor, element.type)?.node.isContainer
          ? 'group/container'
          : 'group'
      )}
      // What the page's CSS needs to know about the block, without a `:has()` (sheet-css.ts, typst-paint.ts).
      data-ul-footnote={element.type === editor.getType(KEYS.footnoteDefinition) ? '' : undefined}
      data-ul-list={element.listStyleType ? '' : undefined}
      data-ul-paragraph={element.type === editor.getType(KEYS.p) && !element.listStyleType ? '' : undefined}
      onMouseEnter={(event) => {
        hover.onEnter();
        if (isDragging) return;
        setDragButtonTop(calcDragButtonTop(editor, element, event.currentTarget));
      }}
      onMouseLeave={hover.onLeave}
    >
      {showGutter && (
        <Gutter>
          <div
            className={cn(
              'slate-blockToolbarWrapper',
              'flex h-fit self-start items-center gap-0.5',
              isInColumn && 'scale-90'
            )}
            style={{ marginTop: `${dragButtonTop}px` }}
          >
            <QuickAddButton />
            <div className="flex items-center">
              <DragHandle
                handleRef={handleRef}
                isDragging={isDragging}
                previewRef={previewRef}
                resetPreview={resetPreview}
                setPreviewTop={setPreviewTop}
              />
            </div>
          </div>
        </Gutter>
      )}

      <div
        ref={previewRef}
        className={cn('-left-0 absolute hidden w-full')}
        style={{ top: `${-previewTop}px` }}
        contentEditable={false}
      />

      <div
        ref={nodeRef}
        id={typeof element.id === 'string' ? `block-${element.id}` : undefined}
        data-block-id={typeof element.id === 'string' ? element.id : undefined}
        className="slate-blockWrapper flow-root relative"
        onContextMenu={(event) => {
          if ((event.nativeEvent as MouseEvent & { pointerType?: string }).pointerType === 'touch' || (event.target as Element | null)?.closest?.('[data-plate-open-context-menu="false"]')) return;
          // On text, the system's own text menu (spelling, Cut, Copy, Paste, apps/desktop/src/menu.ts); the block menu is on the handle.
          if ((event.target as Element | null)?.closest?.('[data-slate-node="text"]')) return;
          const blockSelection = editor.getApi(BlockSelectionPlugin).blockSelection;
          blockSelection.addOnContextMenu({ element, event });
          if (!element.id) return;
          event.preventDefault();
          editor.getApi(BlockMenuPlugin).blockMenu.show('context', {
            x: event.clientX,
            y: event.clientY,
          });
        }}
      >
        <BlockSelection {...props} wrapperRef={nodeRef} />
        <MemoizedChildren>{children}</MemoizedChildren>
        <DropLine />
      </div>
    </div>
  );
}

function QuickAddButton() {
  const editor = useEditorRef();
  const element = useElement();

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label="Add block below"
          data-plate-prevent-deselect
          data-plate-prevent-unselect
          onPointerDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const path = editor.api.findPath(element);
            if (path) {
              const nextPath = PathApi.next(path);
              editor.tf.insertNodes(
                editor.api.create.block({ type: KEYS.p, children: [{ text: '' }] }),
                { at: nextPath, select: true }
              );
              editor.tf.focus();
            }
          }}
          className="flex size-7 sm:size-8 items-center justify-center rounded-md text-muted-foreground/60 hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
        >
          <Plus className="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="left">Click to add block below</TooltipContent>
    </Tooltip>
  );
}

function Gutter({
  children,
  className,
  ...props
}: React.ComponentProps<'div'>) {
  const editor = useEditorRef();
  const element = useElement();
  const isSelectionAreaVisible = usePluginOption(
    BlockSelectionPlugin,
    'isSelectionAreaVisible'
  );
  const isImage = isType(editor, element, KEYS.img);

  return (
    <div
      {...props}
      className={cn(
        'slate-gutterLeft',
        isImage ? '-left-22 sm:-left-24' : '-left-14 sm:-left-16',
        'absolute top-0 z-50 flex h-full cursor-default transition-opacity duration-150',
        getPluginByType(editor, element.type)?.node.isContainer
          ? 'group-hover/container:opacity-100'
          : 'group-hover:opacity-100',
        isSelectionAreaVisible && 'hidden',
        'opacity-0 hover:opacity-100 starting:opacity-0',
        className
      )}
      contentEditable={false}
    >
      {children}
    </div>
  );
}

const DragHandle = React.memo(function DragHandle({
  handleRef,
  isDragging,
  previewRef,
  resetPreview,
  setPreviewTop,
}: {
  handleRef?: React.Ref<HTMLButtonElement>;
  isDragging: boolean;
  previewRef: React.RefObject<HTMLDivElement | null>;
  resetPreview: () => void;
  setPreviewTop: (top: number) => void;
}) {
  const editor = useEditorRef();
  const element = useElement();
  const hasDraggedRef = React.useRef(false);
  const dragBlockIdsRef = React.useRef<string[]>([]);
  React.useEffect(() => {
    if (isDragging) {
      hasDraggedRef.current = true;
      if (dragBlockIdsRef.current.length > 0) editor.getApi(BlockSelectionPlugin)?.blockSelection?.set(dragBlockIdsRef.current);
    }
  }, [editor, isDragging]);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          ref={handleRef}
          type="button"
          aria-label="Block actions and drag handle"
          className="flex size-7 sm:size-8 items-center justify-center rounded-md text-muted-foreground/60 hover:bg-accent hover:text-foreground cursor-grab active:cursor-grabbing transition-colors"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (hasDraggedRef.current) {
              hasDraggedRef.current = false;
              return;
            }
            const rect = e.currentTarget.getBoundingClientRect();
            const selection = editor.getApi(BlockSelectionPlugin)?.blockSelection;
            if (selection && !selection.has(element.id as string)) {
              selection.set(element.id as string);
            }
            editor.getApi(BlockMenuPlugin)?.blockMenu?.show(element.id as string, {
              x: rect.right + 6,
              y: rect.top,
            });
          }}
          onMouseDown={(e) => {
            hasDraggedRef.current = false;
            resetPreview();

            if (e.button !== 0 || e.shiftKey) return;

            const blockSelectionApi = editor.getApi(BlockSelectionPlugin)?.blockSelection;
            const blockSelection = blockSelectionApi
              ? blockSelectionApi.getNodes({ sort: true })
              : [];

            let selectionNodes =
              blockSelection.length > 0
                ? blockSelection
                : editor.api.blocks({ mode: 'highest' });

            // If current block is not in selection, use it as the starting point
            if (!selectionNodes.some(([node]) => node.id === element.id)) {
              const path = editor.api.findPath(element);
              if (path) {
                selectionNodes = [[element, path]];
              }
            }

            // Process selection nodes to include list children
            const blocks = expandListItemsWithChildren(
              editor,
              selectionNodes
            ).map(([node]) => node);
            dragBlockIdsRef.current = blocks.map((block) => block.id).filter((id): id is string => typeof id === 'string');

            const elements = createDragPreviewElements(editor, blocks);
            previewRef.current?.append(...elements);
            previewRef.current?.classList.remove('hidden');
            previewRef.current?.classList.add('opacity-0');
            editor.setOption(DndPlugin, 'multiplePreviewRef', previewRef);
          }}
          onMouseEnter={() => {
            if (isDragging) return;

            const blockSelectionApi = editor.getApi(BlockSelectionPlugin)?.blockSelection;
            const blockSelection = blockSelectionApi
              ? blockSelectionApi.getNodes({ sort: true })
              : [];

            let selectedBlocks =
              blockSelection.length > 0
                ? blockSelection
                : editor.api.blocks({ mode: 'highest' });

            // If current block is not in selection, use it as the starting point
            if (!selectedBlocks.some(([node]) => node.id === element.id)) {
              const path = editor.api.findPath(element);
              if (path) {
                selectedBlocks = [[element, path]];
              }
            }

            // Process selection to include list children
            const processedBlocks = expandListItemsWithChildren(
              editor,
              selectedBlocks
            );

            const ids = processedBlocks.map((block) => block[0].id as string);

            if (ids.length > 1 && ids.includes(element.id as string)) {
              const previewTop = calculatePreviewTop(editor, {
                blocks: processedBlocks.map((block) => block[0]),
                element,
              });
              setPreviewTop(previewTop);
            } else {
              setPreviewTop(0);
            }
          }}
          onMouseUp={() => {
            resetPreview();
          }}
          data-plate-prevent-deselect
          data-plate-prevent-unselect
          role="button"
        >
          <DotsSixVerticalIcon className="size-4 text-muted-foreground" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="left">Drag to move, click for menu</TooltipContent>
    </Tooltip>
  );
});

const DropLine = React.memo(function DropLine({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  const { dropLine } = useDropLine();

  if (!dropLine) return null;

  return (
    <div
      {...props}
      className={cn(
        'slate-dropLine',
        'absolute inset-x-0 h-0.5 opacity-100 transition-opacity z-20',
        'bg-brand/80 shadow-xs',
        dropLine === 'top' && '-top-px',
        dropLine === 'bottom' && '-bottom-px',
        className
      )}
    />
  );
});

const createDragPreviewElements = (
  editor: PlateEditor,
  blocks: TElement[]
): HTMLElement[] => {
  const elements: HTMLElement[] = [];
  const ids: string[] = [];

  /**
   * Remove data attributes from the element to avoid recognized as slate
   * elements incorrectly.
   */
  const removeDataAttributes = (element: HTMLElement) => {
    Array.from(element.attributes).forEach((attr) => {
      if (
        attr.name.startsWith('data-slate') ||
        attr.name.startsWith('data-block-id')
      ) {
        element.removeAttribute(attr.name);
      }
    });

    Array.from(element.children).forEach((child) => {
      removeDataAttributes(child as HTMLElement);
    });
  };

  const resolveElement = (node: TElement, index: number) => {
    const domNode = editor.api.toDOMNode(node);
    if (!domNode) return;
    const newDomNode = domNode.cloneNode(true) as HTMLElement;

    // Apply visual compensation for horizontal scroll
    const applyScrollCompensation = (
      original: Element,
      cloned: HTMLElement
    ) => {
      const scrollLeft = original.scrollLeft;

      if (scrollLeft > 0) {
        // Create a wrapper to handle the scroll offset
        const scrollWrapper = document.createElement('div');
        scrollWrapper.style.overflow = 'hidden';
        scrollWrapper.style.width = `${original.clientWidth}px`;

        // Create inner container with the full content
        const innerContainer = document.createElement('div');
        innerContainer.style.transform = `translateX(-${scrollLeft}px)`;
        innerContainer.style.width = `${original.scrollWidth}px`;

        // Move all children to the inner container
        while (cloned.firstChild) {
          innerContainer.append(cloned.firstChild);
        }

        // Apply the original element's styles to maintain appearance
        const originalStyles = window.getComputedStyle(original);
        cloned.style.padding = '0';
        innerContainer.style.padding = originalStyles.padding;

        scrollWrapper.append(innerContainer);
        cloned.append(scrollWrapper);
      }
    };

    applyScrollCompensation(domNode, newDomNode);

    ids.push(node.id as string);
    const wrapper = document.createElement('div');
    wrapper.append(newDomNode);
    wrapper.style.display = 'flow-root';

    const lastDomNode = blocks[index - 1];

    if (lastDomNode) {
      const lastDomElement = editor.api.toDOMNode(lastDomNode);
      if (lastDomElement?.parentElement && domNode.parentElement) {
        const lastDomNodeRect = lastDomElement.parentElement.getBoundingClientRect();
        const domNodeRect = domNode.parentElement.getBoundingClientRect();
        const distance = domNodeRect.top - lastDomNodeRect.bottom;

        // Check if the two elements are adjacent (touching each other)
        if (distance > 15) {
          wrapper.style.marginTop = `${distance}px`;
        }
      }
    }

    removeDataAttributes(newDomNode);
    elements.push(wrapper);
  };

  blocks.forEach((node, index) => {
    resolveElement(node, index);
  });

  editor.setOption(DndPlugin, 'draggingId', ids);

  return elements;
};

const calculatePreviewTop = (
  editor: PlateEditor,
  {
    blocks,
    element,
  }: {
    blocks: TElement[];
    element: TElement;
  }
): number => {
  try {
    const child = editor.api.toDOMNode(element);
    const editable = editor.api.toDOMNode(editor);
    const firstSelectedChild = blocks[0];
    if (!child || !editable || !firstSelectedChild) return 0;

    const firstDomNode = editor.api.toDOMNode(firstSelectedChild);
    if (!firstDomNode) return 0;

    // Get editor's top padding
    const editorPaddingTop = Number(
      window.getComputedStyle(editable).paddingTop.replace('px', '')
    );

    // Calculate distance from first selected node to editor top
    const firstNodeToEditorDistance =
      firstDomNode.getBoundingClientRect().top -
      editable.getBoundingClientRect().top -
      editorPaddingTop;

    // Get margin top of first selected node
    const firstMarginTopString = window.getComputedStyle(firstDomNode).marginTop;
    const marginTop = Number(firstMarginTopString.replace('px', ''));

    // Calculate distance from current node to editor top
    const currentToEditorDistance =
      child.getBoundingClientRect().top -
      editable.getBoundingClientRect().top -
      editorPaddingTop;

    const currentMarginTopString = window.getComputedStyle(child).marginTop;
    const currentMarginTop = Number(currentMarginTopString.replace('px', ''));

    const previewElementsTopDistance =
      currentToEditorDistance -
      firstNodeToEditorDistance +
      marginTop -
      currentMarginTop;

    return Number.isFinite(previewElementsTopDistance) ? previewElementsTopDistance : 0;
  } catch {
    return 0;
  }
};

/** The first line of editable text in a block, or null for a block with none (an image, an equation, a rule). */
const firstLineRect = (block: HTMLElement): DOMRect | null => {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.textContent?.trim() && !node.parentElement?.closest('[contenteditable="false"]')
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  const text = walker.nextNode();
  if (!text) return null;
  const offset = text.textContent!.search(/\S/);
  const range = document.createRange();
  range.setStart(text, offset);
  range.setEnd(text, offset + 1);
  const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
  return rect.height > 0 ? rect : null;
};

/**
 * Offset that puts the handle beside the block's first line, as Notion does:
 * centered on the first line of text, or flush with the top of a block that
 * has no text. Margins, padding, space the paginator opened above the block
 * and the page zoom (a transform on the sheet) are all read from the layout.
 */
const calcDragButtonTop = (editor: PlateEditor, element: TElement, container: HTMLElement): number => {
  try {
    const block = editor.api.toDOMNode(element);
    const toolbar = container.querySelector<HTMLElement>(':scope > .slate-gutterLeft > .slate-blockToolbarWrapper');
    if (!block || !toolbar) return 0;
    const containerRect = container.getBoundingClientRect();
    // Rects are in screen pixels; the margin is set in the sheet's own, unscaled pixels.
    const scale = container.offsetHeight > 0 ? containerRect.height / container.offsetHeight : 1;
    const toolbarHeight = toolbar.offsetHeight * scale;
    const line = firstLineRect(block);
    // A glyph box is shorter than its line but shares its middle.
    let center: number;
    if (line) {
      center = line.top + line.height / 2;
    } else {
      const box = block.getBoundingClientRect();
      center = box.top + Math.min(box.height, toolbarHeight) / 2;
    }
    const top = (center - toolbarHeight / 2 - containerRect.top) / scale;
    // Negative when the handle is taller than a first line that starts the block.
    return Number.isFinite(top) ? top : 0;
  } catch {
    return 0;
  }
};
