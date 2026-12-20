import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RelatedDocuments } from '@/features/document-outline/related-documents';
import { chipiRequest, loadSendToChipi, saveSendToChipi, threadInstructions } from '@/features/local-agent/comment-request';
import { DraftComposer } from './draft-composer';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.removeItem('underleaf:related-documents');
  localStorage.removeItem('underleaf:draft-preferences');
  localStorage.removeItem('underleaf:send-to-chipi:/docs/Paper.underleaf');
});

function desktop() {
  const doc = { path: 'Notes.underleaf', url: '/live/file%3A%2Fdocs%2FNotes.underleaf' };
  const create = vi.fn().mockResolvedValue(doc);
  const openEditor = vi.fn().mockResolvedValue(undefined);
  const attach = vi.fn().mockResolvedValue({ name: 'brief.txt', path: '/docs/Notes.assets/attachments/brief.txt' });
  vi.stubGlobal('__UNDERLEAF_APP__', { library: { create }, agents: { attach }, openEditor, takeDraft: vi.fn() });
  return { create, attach, openEditor };
}

it('hands off one draft with optional details and attachments outside the URL', async () => {
  const { openEditor, attach, create } = desktop();
  const { container } = render(<DraftComposer disabled={false} onBusy={vi.fn()} />);
  const field = screen.getByLabelText('Draft with Chipi');
  fireEvent.change(field, { target: { value: 'Explain tides' } });
  fireEvent.keyDown(field, { key: 'Enter', shiftKey: true });
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Add audience and length'));
  fireEvent.change(screen.getByLabelText('Audience'), { target: { value: 'Students' } });
  fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [
    { name: 'brief.txt', type: 'text/plain', arrayBuffer: async () => new ArrayBuffer(2) }
  ] } });
  fireEvent.keyDown(field, { key: 'Enter' });
  await waitFor(() => expect(openEditor).toHaveBeenCalledTimes(1));
  expect(attach).toHaveBeenCalledWith('/docs/Notes.underleaf', 'brief.txt', 'text/plain', expect.any(ArrayBuffer));
  expect(openEditor).toHaveBeenCalledWith(expect.stringMatching(/\/live\/file%3A%2Fdocs%2FNotes.underleaf$/),
    { draft: { prompt: 'Explain tides\nAudience: Students', attachments: [expect.objectContaining({ name: 'brief.txt' })] } });
});

it('opens a related document and removes its tab without deleting the file', async () => {
  const { openEditor } = desktop();
  render(<RelatedDocuments path="/docs/Paper.underleaf" />);
  fireEvent.click(screen.getByRole('button', { name: 'New related tab' }));
  fireEvent.change(screen.getByLabelText('New tab name'), { target: { value: 'Notes' } });
  fireEvent.click(screen.getByText('Create tab'));
  await screen.findByText('Notes');
  expect(openEditor).toHaveBeenCalledWith('/live/file%3A%2Fdocs%2FNotes.underleaf', { related: true });
  fireEvent.click(screen.getByLabelText('Remove Notes from tabs'));
  expect(screen.queryByText('Notes')).toBeNull();
});

it('requires an explicit Chipi request and directs answers to the originating thread', () => {
  for (const note of ['ordinary comment', 'ask @Chipi later', '@Chipi', '@Chipiece hello', 'me@chipi.org']) {
    expect(chipiRequest(note)).toBeUndefined();
  }
  expect(chipiRequest(' @Chipi, why here?')).toBe('why here?');
  expect(threadInstructions('abc')).toContain('threadId abc');
});

it('defaults Send to Chipi off for private comments and remembers each document setting', () => {
  expect(loadSendToChipi('/docs/Paper.underleaf')).toBe(false);
  saveSendToChipi('/docs/Paper.underleaf', true);
  expect(loadSendToChipi('/docs/Paper.underleaf')).toBe(true);
  expect(loadSendToChipi('/docs/Other.underleaf')).toBe(false);
});
