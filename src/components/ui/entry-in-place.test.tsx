import { fireEvent, render, screen } from '@testing-library/react';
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

  it('shows a problem typeset, and its text once clicked', () => {
    const entry = { type: 'entry', kind: 'problem', question: 'Show $x^2 \\ge 0$.' };
    const { container } = render(<EntryPreview entry={entry} edit={kitFor(entry)} />);
    expect(container.querySelector('math')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Edit Write the question/ }));
    expect(screen.queryByRole('button', { name: /Edit Write the question/ })).toBeNull();
    expect(screen.getByRole('textbox', { name: /Write the question/ })).toBeVisible();
  });

  it('prints only the filled rows, with no fields or controls', () => {
    const html = renderToStaticMarkup(<EntryPreview entry={{ type: 'entry', kind: 'stats', figures: [{ value: '42%', label: 'Growth' }, {}] }} />);
    expect(html).toContain('42%');
    expect(html).toContain('Growth');
    expect(html).not.toContain('data-edit-field');
    expect(html).not.toContain('Remove');
  });
});
