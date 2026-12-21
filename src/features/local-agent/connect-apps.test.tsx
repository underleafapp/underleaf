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
    (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = {
      mcp: { server: async () => ({ command: '/app/underleaf-mcp', args: ['--root', '/docs'] }) },
    };
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<ConnectApps />);
    await act(async () => {});
    expect(screen.getByTestId('agent-setup-prompt')).toHaveTextContent('/app/underleaf-mcp --root /docs');
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }));
    });
    expect(writeText.mock.calls[0][0]).toContain('/app/underleaf-mcp --root /docs');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });
});

it('shows separate Work configuration with unquoted arguments', async () => {
  (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = {
    mcp: { server: async () => ({ command: '/app/underleaf-mcp', args: ['--root', '/My Documents'] }) },
  };
  render(<ConnectApps />);
  expect(await screen.findByText('/My Documents')).toBeVisible();
  expect(screen.getByText('--root')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Copy prompt' })).toBeVisible();
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  fireEvent.click(screen.getByRole('button', { name: 'Copy Argument 2' }));
  expect(await screen.findByRole('button', { name: 'Copied Argument 2' })).toBeVisible();
  expect(writeText).toHaveBeenLastCalledWith('/My Documents');
});

it('retries local setup and exposes the full prompt when clipboard access fails', async () => {
  const server = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ command: '/app/underleaf-mcp', args: [] });
  (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = { mcp: { server } };
  vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('denied'));
  render(<ConnectApps />);
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Copy prompt' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('copy it manually');
  expect(screen.getByTestId('agent-setup-prompt')).toBeVisible();
});

it('limits the Work onboarding step to manual setup', async () => {
  (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = {
    mcp: { server: async () => ({ command: '/app/underleaf-mcp', args: ['--root', '/docs'] }) },
  };
  render(<ConnectApps workOnly />);
  expect(await screen.findByRole('button', { name: 'Copy Command' })).toBeVisible();
  expect(screen.queryByTestId('agent-setup-prompt')).toBeNull();
});
