import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('@platejs/math', async () => {
  const { createSlatePlugin } = await import('platejs');
  const stub = (key: string) => createSlatePlugin({ key });
  return {
    BaseEquationPlugin: stub('equation'),
    BaseInlineEquationPlugin: stub('inline_equation'),
    MathRules: { markdown: () => [] },
    insertEquation: vi.fn(),
    insertInlineEquation: vi.fn(),
    getEquationHtml: () => '',
  };
});

vi.mock('@platejs/math/react', async () => {
  const { createPlatePlugin } = await import('platejs/react');
  return {
    EquationPlugin: createPlatePlugin({ key: 'equation' }),
    InlineEquationPlugin: createPlatePlugin({ key: 'inline_equation' }),
    useEquationElement: () => undefined,
    useEquationInput: () => undefined,
  };
});

import { Editor, EditorContainer } from '@/components/ui/editor';
import { Toolbar, ToolbarButton, ToolbarSplitButton, ToolbarSplitButtonPrimary, ToolbarSplitButtonSecondary } from '@/components/ui/toolbar';
import { TooltipProvider } from '@/components/ui/plate/tooltip';
import { Plate, usePlateEditor } from 'platejs/react';
import { cleanup } from '@testing-library/react';
import { EDITOR_ACTIONS, EDITOR_SHORTCUTS } from '@/editor/action-registry';
import { CurrentBlockSourceSheet } from '@/components/current-block-source-sheet';
import { ActiveBlockMarkdown } from '@/components/active-block-markdown';
import { moveSelectedBlocks } from '@/components/editor/transforms';
import { DndKit } from '@/components/editor/plugins/dnd-kit';
import { BasicBlocksKit } from '@/components/editor/plugins/basic-blocks-kit';
import { BlockSelectionKit } from '@/components/editor/plugins/block-selection-kit';

function TestPlateWrapper({ children }: { children: React.ReactNode }) {
  const editor = usePlateEditor({
    value: [{ id: 'test-1', type: 'p', children: [{ text: 'Test text' }] }],
  });
  return (
    <TooltipProvider>
      <Plate editor={editor}>{children}</Plate>
    </TooltipProvider>
  );
}

function DraggableTestPlateWrapper({ children }: { children: React.ReactNode }) {
  const editor = usePlateEditor({
    plugins: [...BlockSelectionKit, ...BasicBlocksKit, ...DndKit],
    value: [{ id: 'block-1', type: 'p', children: [{ text: 'Hello draggable block' }] }],
  });
  return (
    <TooltipProvider>
      <Plate editor={editor}>{children}</Plate>
    </TooltipProvider>
  );
}

describe('Editor Behavior & Repair Plan Verification', () => {
  beforeEach(() => {
    cleanup();
  });

  describe('Phase 1: Scroll & Layout Topology (E-001, E-002, E-003, E-006)', () => {
    it('EditorContainer does not enforce overflow-y-auto to prevent nested vertical scroll owners', () => {
      const { container } = render(
        <TestPlateWrapper>
          <EditorContainer>
            <div data-testid="content">Editor Content</div>
          </EditorContainer>
        </TestPlateWrapper>
      );
      const editorContainerEl = container.querySelector('[class*="relative w-full"]') as HTMLElement;
      expect(editorContainerEl.className).not.toContain('overflow-y-auto');
      expect(editorContainerEl.className).toContain('overflow-visible');
    });

    it('Editor contenteditable allows left gutter drag handles without clipping or inner scrollbars', () => {
      const { container } = render(
        <TestPlateWrapper>
          <Editor variant="default" />
        </TestPlateWrapper>
      );
      const editorEl = container.querySelector('[data-slate-editor]') || container.querySelector('[contenteditable="true"]') || container.firstElementChild;
      expect((editorEl as HTMLElement).className).not.toContain('overflow-x-clip');
      expect((editorEl as HTMLElement).className).not.toContain('overflow-x-hidden');
    });
  });

  describe('Phase 5: Toolbar Semantics & Accessibility (E-019, E-020, E-021, E-023)', () => {
    it('ToolbarButton renders aria-pressed for toggle states without wrapping in radiogroups', () => {
      render(
        <TooltipProvider>
          <Toolbar>
            <ToolbarButton pressed={true} aria-label="Bold">
              Bold
            </ToolbarButton>
          </Toolbar>
        </TooltipProvider>
      );
      const button = screen.getByRole('button', { name: 'Bold' });
      expect(button).toBeInTheDocument();
      expect(button).toHaveAttribute('aria-pressed', 'true');
      expect(button).toHaveAttribute('data-pressed', 'true');
      // Should not be role="radio"
      expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    });

    it('ToolbarSplitButton renders a valid non-nested button group', () => {
      render(
        <TooltipProvider>
          <Toolbar>
            <ToolbarSplitButton aria-label="List formatting">
              <ToolbarSplitButtonPrimary aria-label="Bulleted list">
                <span>List Icon</span>
              </ToolbarSplitButtonPrimary>
              <ToolbarSplitButtonSecondary aria-label="Choose list style" />
            </ToolbarSplitButton>
          </Toolbar>
        </TooltipProvider>
      );

      const group = screen.getByRole('group', { name: 'List formatting' });
      expect(group).toBeInTheDocument();
      const primary = screen.getByRole('button', { name: 'Bulleted list' });
      const secondary = screen.getByRole('button', { name: 'Choose list style' });
      expect(primary).toBeInTheDocument();
      expect(secondary).toBeInTheDocument();
      // Verify neither button is nested inside the other
      expect(primary.contains(secondary)).toBe(false);
      expect(secondary.contains(primary)).toBe(false);
    });

    it('Canonical action registry defines consistent shortcuts and keywords', () => {
      expect(EDITOR_ACTIONS.duplicateBlocks.shortcut).toBe('⌘D');
      expect(EDITOR_ACTIONS.moveBlockUp.shortcut).toBe('⌥⇧↑');
      expect(EDITOR_ACTIONS.moveBlockDown.shortcut).toBe('⌥⇧↓');
      expect(EDITOR_ACTIONS.bold.shortcut).toBe('⌘B');
      expect(EDITOR_ACTIONS.italic.shortcut).toBe('⌘I');
      expect(EDITOR_ACTIONS.strikethrough.shortcut).toBe('⌘⇧M');
      expect(EDITOR_SHORTCUTS.moveUp.keys).toBe('alt+shift+up');
      expect(EDITOR_SHORTCUTS.moveDown.keys).toBe('alt+shift+down');
    });
  });

  describe('Phase 4: Active-Block Markdown Mode (E-014, E-015, E-016)', () => {
    const createMockEditor = (children: any[]) => {
      const editor: any = {
        children,
        selection: { anchor: { path: [0, 0], offset: 0 }, focus: { path: [0, 0], offset: 0 } },
        tf: {
          withoutNormalizing: (fn: () => void) => fn(),
          removeNodes: vi.fn(),
          insertNodes: vi.fn(),
          focus: vi.fn(),
          select: vi.fn(),
        },
        api: {
          start: vi.fn(() => ({ path: [0, 0], offset: 0 })),
        },
        getApi: () => ({
          blockSelection: {
            getNodes: () => [],
            set: vi.fn(),
            unselect: vi.fn(),
          },
        }),
        getTransforms: () => ({
          blockSelection: {
            duplicate: vi.fn(),
            removeNodes: vi.fn(),
          },
        }),
      };
      return editor;
    };

    it('ActiveBlockMarkdown renders in-place textarea and preserves stable block ID upon apply', () => {
      const mockEditor = createMockEditor([
        { id: 'block-1', type: 'p', children: [{ text: 'Hello world' }] },
        { id: 'block-2', type: 'p', children: [{ text: 'Second block' }] },
      ]);
      const onClose = vi.fn();

      render(
        <ActiveBlockMarkdown
          editor={mockEditor}
          blockId="block-1"
          onClose={onClose}
        />
      );

      const textarea = screen.getByLabelText('Active block markdown input') as HTMLTextAreaElement;
      expect(textarea.value).toContain('Hello world');

      fireEvent.change(textarea, { target: { value: '## Updated Heading' } });
      const applyButton = screen.getByRole('button', { name: 'Apply' });
      fireEvent.click(applyButton);

      expect(mockEditor.tf.removeNodes).toHaveBeenCalledWith({ at: [0] });
      expect(mockEditor.tf.insertNodes).toHaveBeenCalled();
      const inserted = mockEditor.tf.insertNodes.mock.calls[0][0];
      expect(inserted[0].id).toBe('block-1');
      expect(inserted[0].type).toBe('h2');
      expect(onClose).toHaveBeenCalled();
    });

    it('ActiveBlockMarkdown cancels and restores focus on Escape key', () => {
      const mockEditor = createMockEditor([
        { id: 'block-1', type: 'p', children: [{ text: 'Content' }] },
      ]);
      const onClose = vi.fn();

      render(
        <ActiveBlockMarkdown
          editor={mockEditor}
          blockId="block-1"
          onClose={onClose}
        />
      );

      const textarea = screen.getByLabelText('Active block markdown input');
      fireEvent.keyDown(textarea, { key: 'Escape' });

      expect(onClose).toHaveBeenCalled();
      expect(mockEditor.tf.focus).toHaveBeenCalled();
      expect(mockEditor.tf.removeNodes).not.toHaveBeenCalled();
    });

    it('CurrentBlockSourceSheet handles preview mode and multi-block deserialization cleanly', () => {
      const mockEditor = createMockEditor([
        { id: 'b1', type: 'p', children: [{ text: 'Original paragraph' }] },
      ]);
      const onOpenChange = vi.fn();

      render(
        <CurrentBlockSourceSheet
          editor={mockEditor}
          blockId="b1"
          open={true}
          onOpenChange={onOpenChange}
        />
      );

      // Switch to preview tab
      const previewTab = screen.getByRole('tab', { name: /preview/i });
      fireEvent.click(previewTab);
      expect(previewTab).toHaveAttribute('aria-selected', 'true');

      // Switch back to edit tab
      const editTab = screen.getByRole('tab', { name: /edit/i });
      fireEvent.click(editTab);

      const textarea = screen.getByRole('textbox', { name: /block markdown source/i }) as HTMLTextAreaElement;
      fireEvent.change(textarea, { target: { value: 'First paragraph\n\nSecond paragraph' } });

      const applyBtn = screen.getByRole('button', { name: /apply to block/i });
      fireEvent.click(applyBtn);

      expect(mockEditor.tf.removeNodes).toHaveBeenCalledWith({ at: [0] });
      expect(mockEditor.tf.insertNodes).toHaveBeenCalled();
      const inserted = mockEditor.tf.insertNodes.mock.calls[0][0];
      expect(inserted.length).toBe(2);
      expect(inserted[0].id).toBe('b1');
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  describe('Phase 3: Block Reordering (E-008, E-012)', () => {
    it('moveSelectedBlocks moves active focused block when blockSelection is empty', () => {
      const mockEditor: any = {
        children: [
          { id: 'b0', type: 'p', children: [{ text: 'Block 0' }] },
          { id: 'b1', type: 'p', children: [{ text: 'Block 1' }] },
          { id: 'b2', type: 'p', children: [{ text: 'Block 2' }] },
        ],
        selection: { anchor: { path: [1, 0], offset: 0 }, focus: { path: [1, 0], offset: 0 } },
        tf: {
          withoutNormalizing: (fn: () => void) => fn(),
          removeNodes: vi.fn(),
          insertNodes: vi.fn(),
        },
        getApi: () => ({
          blockSelection: {
            getNodes: () => [],
            set: vi.fn(),
          },
        }),
      };

      moveSelectedBlocks(mockEditor, 'up');
      expect(mockEditor.tf.removeNodes).toHaveBeenCalledWith({ at: [1] });
      expect(mockEditor.tf.insertNodes).toHaveBeenCalled();
      expect(mockEditor.tf.insertNodes.mock.calls[0][1]).toEqual({ at: [0] });
    });
  });

  describe('Phase 3: Drag Handle & Block Draggable (Plate.js)', () => {
    it('renders gutter with QuickAdd and DragHandle for draggable top-level blocks', () => {
      render(
        <DraggableTestPlateWrapper>
          <EditorContainer>
            <Editor variant="default" />
          </EditorContainer>
        </DraggableTestPlateWrapper>
      );

      const quickAddBtn = screen.getByRole('button', { name: 'Add block below' });
      const dragHandleBtn = screen.getByRole('button', { name: 'Block actions and drag handle' });

      expect(quickAddBtn).toBeInTheDocument();
      expect(dragHandleBtn).toBeInTheDocument();
      expect(dragHandleBtn).toHaveAttribute('draggable', 'true');
    });

    it('reorders editor blocks correctly when onDropNode executes', async () => {
      const { onDropNode } = await import('@platejs/dnd');
      const { renderHook } = await import('@testing-library/react');

      const initialValue = [
        { id: 'b0', type: 'p', children: [{ text: 'Block 0' }] },
        { id: 'b1', type: 'p', children: [{ text: 'Block 1' }] },
        { id: 'b2', type: 'p', children: [{ text: 'Block 2' }] },
      ];

      const { result } = renderHook(() =>
        usePlateEditor({
          plugins: [...BasicBlocksKit, ...DndKit],
          value: initialValue,
        })
      );
      const testEditor = result.current;

      const elementB2 = testEditor.children[2] as any;
      const elementB0 = testEditor.children[0] as any;

      // Mock nodeRef bounding rect for drop target B0
      const mockNodeRef = {
        current: {
          getBoundingClientRect: () => ({
            top: 100,
            bottom: 200,
            left: 50,
            right: 500,
            height: 100,
            width: 450,
          }),
        },
      };

      // Mock monitor hovering near top of Block 0 (y = 120, middle is 150 -> direction: top)
      const mockMonitor = {
        getClientOffset: () => ({ x: 100, y: 120 }),
        canDrop: () => true,
      };

      onDropNode(testEditor, {
        dragItem: {
          id: 'b2',
          editorId: testEditor.id,
          element: elementB2,
        } as any,
        element: elementB0,
        monitor: mockMonitor as any,
        nodeRef: mockNodeRef,
        orientation: 'vertical',
      });

      // B2 should have been moved to index 0
      expect((testEditor.children[0] as any).id).toBe('b2');
      expect((testEditor.children[1] as any).id).toBe('b0');
      expect((testEditor.children[2] as any).id).toBe('b1');
    });
  });

  describe('Text Selection & Floating Toolbar Performance', () => {
    it('Editor and EditorContainer enable text selection and apply brand selection background', () => {
      const { container } = render(
        <TestPlateWrapper>
          <EditorContainer>
            <Editor variant="default" />
          </EditorContainer>
        </TestPlateWrapper>
      );
      const containerEl = container.querySelector('[class*="relative w-full"]') as HTMLElement;
      expect(containerEl.className).toContain('select-text');
      expect(containerEl.className).toContain('selection:bg-brand/25');

      const editorEl = container.querySelector('[data-slate-editor]') || container.querySelector('[contenteditable="true"]') || container.firstElementChild;
      expect((editorEl as HTMLElement).className).toContain('select-text');
    });
  });
});
