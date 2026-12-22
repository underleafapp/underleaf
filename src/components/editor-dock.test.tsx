import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createPlateEditor, ParagraphPlugin, Plate } from 'platejs/react';

import { dockShift, EditorDock } from '@/components/editor-dock';
import { TooltipProvider } from '@/components/ui/tooltip';

function renderDock(readOnly: boolean, value: unknown[] = [{ id: 'a', type: 'p', children: [{ text: 'x' }] }], caret?: number[]) {
  const editor = createPlateEditor({
    plugins: [ParagraphPlugin],
    value: value as never,
  });
  if (caret) editor.tf.select({ path: caret, offset: 0 });
  return render(
    <TooltipProvider>
      <Plate editor={editor} readOnly={readOnly}>
        <EditorDock />
      </Plate>
    </TooltipProvider>,
  );
}

describe('EditorDock', () => {
  it('renders the docked toolbar with its groups when editing', () => {
    const { container } = renderDock(false);
    const dock = container.querySelector('[data-slot="editor-dock"]');
    expect(dock).not.toBeNull();
    expect(dock!.className).toContain('print:hidden');
    expect(screen.getByRole('toolbar', { name: 'Editing toolbar' })).toBeInTheDocument();
    expect(screen.getAllByRole('button').length).toBeGreaterThanOrEqual(6);
  });

  it('offers text style and lists in a paragraph, leaves marks to the selection toolbar, and keeps the rest in More', () => {
    renderDock(false, undefined, [0, 0]);
    expect(screen.getByRole('button', { name: /^Text/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bulleted list' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Bold|Italic|Underline|Link/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Undo/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
  });

  it('hides text tools where they do not apply, such as a code block', () => {
    renderDock(false, [{ id: 'c', type: 'code_block', children: [{ type: 'code_line', children: [{ text: 'x' }] }] }], [0, 0, 0]);
    expect(screen.queryByRole('button', { name: 'Bulleted list' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Text/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument();
  });

  it('keeps lists but not the text style picker inside a table cell', () => {
    const table = { id: 't', type: 'table', children: [{ type: 'tr', children: [{ type: 'td', children: [{ type: 'p', children: [{ text: 'x' }] }] }] }] };
    renderDock(false, [table], [0, 0, 0, 0, 0]);
    expect(screen.getByRole('button', { name: 'Bulleted list' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Text/ })).toBeNull();
  });

  it('is hidden when the editor is read-only', () => {
    const { container } = renderDock(true);
    expect(container.querySelector('[data-slot="editor-dock"]')).toBeNull();
  });

  it('submits inline Ask Chipi prompts silently to the global agent conversation', async () => {
    const { vi } = await import('vitest');
    const userEvent = (await import('@testing-library/user-event')).default;
    const { AskAgentContext } = await import('@/features/local-agent/ask-agent-context');
    const askAgent = vi.fn();
    const user = userEvent.setup();
    const editor = createPlateEditor({
      plugins: [ParagraphPlugin],
      value: [{ id: 'a', type: 'p', children: [{ text: 'Hello' }] }] as never,
    });
    render(
      <TooltipProvider>
        <Plate editor={editor}>
          <AskAgentContext value={askAgent}>
            <EditorDock />
          </AskAgentContext>
        </Plate>
      </TooltipProvider>,
    );
    await user.click(screen.getByRole('button', { name: /Ask Chipi/ }));
    await user.type(screen.getByRole('textbox', { name: 'Ask Chipi for a change' }), 'Tighten this paragraph{Enter}');
    expect(askAgent).toHaveBeenCalledWith('Tighten this paragraph', expect.objectContaining({ silent: true }));
  });
});

describe('dockShift', () => {
  it('centers the pill under the page', () => {
    // Desk 1200, page centered at 500, pill 600 wide: left 200, desk-centered left 300.
    expect(dockShift(500, 1200, 0, 600)).toBe(-100);
  });

  it('slides left only as far as the zoom buttons need', () => {
    // Under the page the pill would end at 1050; it must end by 1200 - 140 = 1060.
    expect(dockShift(750, 1200, 140, 600)).toBe(150);
    expect(dockShift(800, 1200, 140, 600)).toBe(160);
  });

  it('never passes the desk left edge', () => {
    expect(dockShift(100, 800, 140, 700)).toBe(12 - 50);
    // Nor the word count in the corner.
    expect(dockShift(100, 800, 140, 400, 120)).toBe(120 - 200);
  });
});
