import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import type { McpClientId, McpClientStatus } from '@/lib/desktop-app';
import { ConnectApps } from './connect-apps';

function install(statuses: Record<McpClientId, McpClientStatus>) {
  const connect = vi.fn(async (id: McpClientId, enable: boolean) => ({ ...statuses[id], configured: enable }));
  (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__ = { mcp: { status: vi.fn(async (id: McpClientId) => statuses[id]), connect } };
  return connect;
}

afterEach(() => {
  delete (window as { __UNDERLEAF_APP__?: unknown }).__UNDERLEAF_APP__;
});

describe('ConnectApps', () => {
  it('is not shown in the browser', () => {
    const { container } = render(<ConnectApps />);
    expect(container).toBeEmptyDOMElement();
  });

  it('adds Underleaf to Claude in one click and says to restart it', async () => {
    const connect = install({
      'claude-desktop': { available: true, configured: false },
      claude: { available: true, configured: true },
      codex: { available: false, configured: false },
      cursor: { available: true, configured: true, current: false },
    });
    render(<ConnectApps />);
    await act(async () => {});

    const claude = screen.getByRole('listitem', { name: 'Claude' });
    expect(within(claude).getByText('Not added.')).toBeInTheDocument();
    expect(within(screen.getByRole('listitem', { name: 'Codex' })).queryByRole('button')).toBeNull();
    expect(within(screen.getByRole('listitem', { name: 'Claude Code' })).getByRole('button', { name: 'Remove Underleaf from Claude Code' })).toBeInTheDocument();
    expect(within(screen.getByRole('listitem', { name: 'Cursor' })).getByText('Added for another copy of Underleaf.')).toBeInTheDocument();

    await act(async () => { fireEvent.click(within(claude).getByRole('button', { name: 'Add Underleaf to Claude' })); });
    expect(connect).toHaveBeenCalledWith('claude-desktop', true);
    expect(within(claude).getByText(/Added\. Quit and reopen Claude/)).toBeInTheDocument();
  });

  it('copies a setup prompt for agents that can add Underleaf themselves', async () => {
    const server = { command: '/app/underleaf-mcp', args: ['--root', '/docs'] };
    install({
      'claude-desktop': { available: true, configured: false, server },
      claude: { available: true, configured: false, server },
      codex: { available: false, configured: false, server },
      cursor: { available: true, configured: true, server },
    });
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<ConnectApps />);
    await act(async () => {});
    expect(within(screen.getByRole('listitem', { name: 'Claude' })).getByRole('button', { name: 'Copy a setup prompt for Claude' })).toBeInTheDocument();
    expect(within(screen.getByRole('listitem', { name: 'Codex' })).queryByRole('button', { name: /setup prompt/ })).toBeNull();
    expect(within(screen.getByRole('listitem', { name: 'Cursor' })).queryByRole('button', { name: /setup prompt/ })).toBeNull();
    const code = screen.getByRole('listitem', { name: 'Claude Code' });
    await act(async () => { fireEvent.click(within(code).getByRole('button', { name: 'Copy a setup prompt for Claude Code' })); });
    expect(writeText.mock.calls[0][0]).toContain('claude mcp add --scope user underleaf -- /app/underleaf-mcp --root /docs');
    expect(within(code).getByRole('button', { name: 'Copy a setup prompt for Claude Code' })).toHaveTextContent('Copied');
  });

  it('shows a failure and lets the person try again', async () => {
    const connect = install({
      'claude-desktop': { available: true, configured: false },
      claude: { available: true, configured: false },
      codex: { available: true, configured: false },
      cursor: { available: true, configured: false },
    });
    connect.mockRejectedValueOnce(new Error('claude_desktop_config.json is not valid JSON, so Underleaf left it as it is.'));
    render(<ConnectApps />);
    await act(async () => {});
    const claude = screen.getByRole('listitem', { name: 'Claude' });
    await act(async () => { fireEvent.click(within(claude).getByRole('button', { name: 'Add Underleaf to Claude' })); });
    expect(within(claude).getByText(/not valid JSON/)).toBeInTheDocument();
    await act(async () => { fireEvent.click(within(claude).getByRole('button', { name: /Try Again/ })); });
    expect(connect).toHaveBeenLastCalledWith('claude-desktop', true);
  });
});
