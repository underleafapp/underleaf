import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { EntryPreview } from '@underleaf/document-export/entry-element-static';
import { createEditKit } from './edit-in-place';

function kitFor(entry: Record<string, unknown>, write = vi.fn()) {
  return createEditKit({ id: 'e1', readOnly: false, read: () => entry, write });
}

describe('component entries edited in place', () => {
  it('turns each signer into fields on the page, with a blank one to start', () => {
    const entry = { type: 'entry', kind: 'signature' };
    render(<EntryPreview entry={entry} edit={kitFor(entry)} />);
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Title' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Signer/ })).toBeInTheDocument();
  });

  it('keeps each field on its own stored row, blank rows included', () => {
    const entry = { type: 'entry', kind: 'timeline', milestones: [{ date: 'Q1' }, {}, { date: 'Q3', event: 'Launch' }] };
    render(<EntryPreview entry={entry} edit={kitFor(entry)} />);
    expect(screen.getAllByRole('textbox', { name: 'Date' })).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: 'Remove milestone' })).toHaveLength(3);
  });

  it('prints only the filled rows, with no fields or controls', () => {
    const html = renderToStaticMarkup(<EntryPreview entry={{ type: 'entry', kind: 'timeline', milestones: [{ date: 'Q1', event: 'Launch' }, {}] }} />);
    expect(html).toContain('Q1');
    expect(html).toContain('Launch');
    expect(html).not.toContain('data-edit-field');
    expect(html).not.toContain('Remove');
  });
});
