import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

import { ConnectApps } from './connect-apps';

afterEach(() => {
  delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__;
});

describe('ConnectApps', () => {
  it('is not shown in the browser', () => {
    const { container } = render(<ConnectApps />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows one prompt naming this app and copies it', async () => {
    (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = { mcp: { server: async () => ({ command: '/app/underleaf-mcp', args: ['--root', '/docs'] }) } };
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<ConnectApps />);
    await act(async () => {});
    expect(screen.getByTestId('agent-setup-prompt')).toHaveTextContent('/app/underleaf-mcp --root /docs');
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy Prompt' })); });
    expect(writeText.mock.calls[0][0]).toContain('/app/underleaf-mcp --root /docs');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });
});

it('shows separate Work configuration with unquoted arguments', async () => {
  (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = { mcp: { server: async () => ({ command: '/app/underleaf-mcp', args: ['--root', '/My Documents'] }) } };
  render(<ConnectApps />);
  fireEvent.click(screen.getByText('ChatGPT Work'));
  expect(await screen.findByText('/My Documents')).toBeVisible();
  expect(screen.getByText('--root')).toBeVisible();
  expect(screen.queryByTestId('agent-setup-prompt')).toBeNull();
});
