import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  editor: { getApi: vi.fn(() => ({ table: { getSelectedCells: () => ['cell-a', 'cell-b'] } })) },
  setCellBackground: vi.fn(),
}));

vi.mock('platejs/react', async () => ({ ...(await vi.importActual<typeof import('platejs/react')>('platejs/react')), useEditorRef: () => mocks.editor }));
vi.mock('@platejs/table', async () => ({ ...(await vi.importActual<typeof import('@platejs/table')>('@platejs/table')), setCellBackground: mocks.setCellBackground }));

import { CellFillMenu } from './table-cell-look';

describe('cell fill', () => {
  it('names the fill and clears it from every selected cell', async () => {
    const user = userEvent.setup();
    render(<CellFillMenu value="#FFFFFF" />);
    const button = screen.getByRole('button', { name: 'Cell fill' });
    expect(button).toHaveTextContent('white');
    fireEvent.click(button);
    await user.click(screen.getByRole('menuitem', { name: 'No fill' }));
    expect(mocks.setCellBackground).toHaveBeenCalledWith(mocks.editor, { color: null, selectedCells: ['cell-a', 'cell-b'] });
  });
});
