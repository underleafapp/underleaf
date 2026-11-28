import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createPlateEditor, ParagraphPlugin, Plate } from 'platejs/react';

import { EditorDock } from '@/components/editor-dock';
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
