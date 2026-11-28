import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Toolbar } from '@/components/ui/toolbar';
import { TooltipProvider } from '@/components/ui/plate/tooltip';

const tableMocks = vi.hoisted(() => ({
  editor: {
    getApi: vi.fn(() => ({
      table: { getSelectedCells: () => ['cell-a'] },
    })),
  },
  setCellBackground: vi.fn(),
}));

vi.mock('platejs/react', async () => {
  const actual = await vi.importActual<typeof import('platejs/react')>(
    'platejs/react'
  );

  return { ...actual, useEditorRef: () => tableMocks.editor };
});

vi.mock('@platejs/table', async () => {
  const actual = await vi.importActual<typeof import('@platejs/table')>(
    '@platejs/table'
  );

  return { ...actual, setCellBackground: tableMocks.setCellBackground };
});

import { TableColorMenu } from './table-color-menu';

const featureSource = readFileSync(
  resolve(import.meta.dirname, 'table-color-menu.tsx'),
  'utf8'
);
const tableElementSource = readFileSync(
  resolve(import.meta.dirname, '../../components/ui/table-node.tsx'),
  'utf8'
);

describe('table color menu boundary', () => {
  it('keeps cell background behavior in a feature-local component', () => {
    expect(featureSource).toContain('export function TableColorMenu');
    expect(featureSource).toContain('setCellBackground');
    expect(featureSource).toContain('selectedCells');
    expect(featureSource).not.toContain('table-node');
  });

  it('keeps the table toolbar wired to the extracted color control', () => {
    expect(tableElementSource).toContain('<TableColorMenu />');
    expect(tableElementSource).not.toContain('function ColorDropdownMenu');
  });

  it('preserves the clear-background interaction and selected-cell payload', async () => {
    const user = userEvent.setup();

    render(
      <TooltipProvider>
        <Toolbar>
          <TableColorMenu />
        </Toolbar>
      </TooltipProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Background color' }));
    await user.click(screen.getByRole('menuitem', { name: 'Clear' }));

    expect(tableMocks.setCellBackground).toHaveBeenCalledWith(
      tableMocks.editor,
      { color: null, selectedCells: ['cell-a'] }
    );
  });
});
