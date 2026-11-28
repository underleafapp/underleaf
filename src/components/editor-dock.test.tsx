import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createPlateEditor, ParagraphPlugin, Plate } from 'platejs/react';

import { dockShift, EditorDock } from '@/components/editor-dock';
import { TooltipProvider } from '@/components/ui/plate/tooltip';

function renderDock(readOnly: boolean) {
  const editor = createPlateEditor({
    plugins: [ParagraphPlugin],
    value: [{ id: 'a', type: 'p', children: [{ text: 'x' }] }] as never,
  });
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
    expect(screen.getAllByRole('button').length).toBeGreaterThanOrEqual(8);
  });

  it('is hidden when the editor is read-only', () => {
    const { container } = renderDock(true);
    expect(container.querySelector('[data-slot="editor-dock"]')).toBeNull();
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
  });
});
