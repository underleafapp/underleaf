import { createRef } from 'react';
import { Plate, createPlateEditor } from 'platejs/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import type { LocalAgentInfo } from '@underleaf/contracts/agent/local-agent';

import { Chipi } from '@/features/chipi/chipi';
import { AgentComposer } from './agent-composer';
import { AgentHistory } from './agent-history';
import { AgentPicker } from './agent-picker';
import { Reply, Request } from './agent-turn';
import { AgentSetup, AgentWelcome } from './agent-welcome';
import type { SavedChat } from './chat-history';
import { setDocumentBridge } from './document-bridge';
import { useLocalAgentStore, type AgentTurn } from './local-agent-store';
import { runUndoOps } from './turn-changes';
import { TurnReviewRow } from './turn-review';

const AGENTS: LocalAgentInfo[] = [
  {
    id: 'claude',
    name: 'Claude',
    available: true,
    signedIn: true,
    models: [
      {
        id: 'default',
        label: 'Default',
        description: 'Your Claude setting: Sonnet 5.5',
        efforts: [
          { id: 'default', label: 'Default', description: 'Your Claude setting: High' },
          { id: 'low', label: 'Low', description: 'Answers quickly' },
          { id: 'high', label: 'High', description: 'Thinks longer' },
        ],
      },
      {
        id: 'haiku',
        label: 'Haiku',
        description: 'Quickest, for small changes',
      },
    ],
  },
  {
    id: 'codex',
    name: 'Codex',
    available: true,
    signedIn: true,
    models: [
      {
        id: 'gpt-5',
        label: 'GPT-5',
        description: 'OpenAI flagship',
        efforts: [
          { id: 'default', label: 'Default', description: 'Whatever Codex is set to' },
          { id: 'medium', label: 'Medium', description: 'Balanced' },
          { id: 'high', label: 'High', description: 'Deeper reasoning' },
        ],
      },
    ],
  },
];

describe('Chipi', () => {
  it('exposes an accessible label when passed and supports moods', () => {
    render(
      <MotionConfig reducedMotion="user">
        <Chipi size={48} mood="thinking" label="Chipi, thinking" />
      </MotionConfig>,
    );
    expect(screen.getByRole('img', { name: 'Chipi, thinking' })).toBeInTheDocument();
  });
});

describe('AgentPicker with Detent Effort dial', () => {
  it('opens the Detent effort track and allows clicking or stepping efforts and picking models', async () => {
    const onPick = vi.fn();
    const onEffortChange = vi.fn();
    render(
      <MotionConfig reducedMotion="user">
        <AgentPicker
          agent="claude"
          model="default"
          effort="default"
          agents={AGENTS}
          running={false}
          onPick={onPick}
          onEffortChange={onEffortChange}
        />
      </MotionConfig>,
    );

    const trigger = screen.getByRole('button', { name: 'Model and thinking' });
    expect(trigger).toHaveTextContent('Sonnet 5.5 · High');
    fireEvent.click(trigger);

    const effortGroup = await screen.findByRole('radiogroup', { name: 'Thinking effort' });
    fireEvent.click(within(effortGroup).getByRole('radio', { name: 'Low' }));
    expect(onEffortChange).toHaveBeenCalledWith('low');

    fireEvent.keyDown(effortGroup, { key: 'ArrowRight' });
    expect(onEffortChange).toHaveBeenCalled();

    // Every assistant is listed beside the models; pointing at one shows its models.
    expect(screen.getByRole('option', { name: /Default \(Sonnet 5\.5\)/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: /Codex/ }));
    expect(screen.getByRole('tab', { name: /Codex/ })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('option', { name: /GPT-5/ }));
    expect(onPick).toHaveBeenCalledWith('codex', 'gpt-5');
  });

  it('blocks switching assistant while running', async () => {
    const onPick = vi.fn();
    render(
      <MotionConfig reducedMotion="user">
        <AgentPicker
          agent="claude"
          model="default"
          effort="default"
          agents={AGENTS}
          running
          onPick={onPick}
          onEffortChange={vi.fn()}
        />
      </MotionConfig>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Model and thinking' }));
    expect(await screen.findByRole('tab', { name: /Codex/ })).toBeDisabled();
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('AgentWelcome', () => {
  it('renders Chipi and numbered prompt starters that pick on click or key press', () => {
    const onPick = vi.fn();
    render(
      <MotionConfig reducedMotion="user">
        <AgentWelcome hasSelection={false} mood="idle" onPick={onPick} />
      </MotionConfig>,
    );
    expect(screen.getByRole('img', { name: 'Chipi, idle' })).toBeInTheDocument();
    const first = screen.getByRole('button', { name: /Tighten the introduction/ });
    fireEvent.click(first);
    expect(onPick).toHaveBeenCalledWith('Tighten the introduction');

    fireEvent.keyDown(first, { key: '2' });
    expect(onPick).toHaveBeenCalledWith('Check references and citations');
  });
});

describe('AgentComposer tray', () => {
  const baseProps = () => ({
    composerRef: createRef<HTMLTextAreaElement>(),
    agent: 'claude' as const,
    model: 'default',
    effort: 'default',
    agents: AGENTS,
    turns: [] as AgentTurn[],
    chats: [],
    openChatRow: undefined,
    queue: [],
    queuePaused: false,
    running: false,
    available: true,
    noneInstalled: false,
    draft: '',
    suggestion: 'tighten the introduction',
    selectionPreview: 'Selected paragraph text',
    includeSelection: true,
    onDraftChange: vi.fn(),
    onIncludeSelectionChange: vi.fn(),
    onPickAgent: vi.fn(),
    onEffortChange: vi.fn(),
    onOpenChat: vi.fn(),
    onDeleteChat: vi.fn(),
    onNewChat: vi.fn(),
    onEditQueued: vi.fn(),
    onRemoveQueued: vi.fn(),
    onResumeQueue: vi.fn(),
    onSubmit: vi.fn(),
    onStop: vi.fn(),
  });

  it('preserves onboarding textarea selector, toggles selection pill, and shows live status tray', () => {
    const props = baseProps();
    const { rerender } = render(
      <MotionConfig reducedMotion="user">
        <AgentComposer {...props} />
      </MotionConfig>,
    );

    const textarea = screen.getByRole('textbox', { name: 'Message Claude' });
    expect(textarea).toHaveAttribute('aria-label', 'Message Claude');
    expect(textarea).not.toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: "Don't send the selection" }));
    expect(props.onIncludeSelectionChange).toHaveBeenCalledWith(false);

    const runningTurn: AgentTurn = {
      id: 'turn-1',
      agent: 'claude',
      prompt: 'Tighten this',
      items: [{ kind: 'step', step: { id: 's1', name: 'underleaf_read', action: 'document_read', status: 'running' } }],
      status: 'running',
      startedAt: Date.now() - 3000,
    };
    rerender(
      <MotionConfig reducedMotion="user">
        <AgentComposer {...props} turns={[runningTurn]} running />
      </MotionConfig>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Reading the document…');
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(props.onStop).toHaveBeenCalled();
  });

  it('accepts the Tab suggestion when focused in a follow-up conversation', () => {
    const props = baseProps();
    props.turns = [
      {
        id: 't1',
        agent: 'claude',
        prompt: 'Hi',
        items: [{ kind: 'text', text: 'Done.' }],
        status: 'done',
      },
    ];
    render(
      <MotionConfig reducedMotion="user">
        <AgentComposer {...props} />
      </MotionConfig>,
    );
    const textarea = screen.getByRole('textbox', { name: 'Message Claude' });
    fireEvent.focus(textarea);
    expect(screen.getByText('Tab')).toBeInTheDocument();
    fireEvent.keyDown(textarea, { key: 'Tab' });
    expect(props.onDraftChange).toHaveBeenCalledWith('tighten the introduction');
  });
});

describe('TurnReviewRow diff inspector', () => {
  afterEach(() => {
    useLocalAgentStore.setState({ turns: [], running: false });
  });

  it('shows DiffTicks, expands inline word-level block diffs, and accepts changes', () => {
    const turn: AgentTurn = {
      id: 'turn-diff',
      agent: 'claude',
      prompt: 'Edit intro',
      items: [],
      status: 'done',
      review: 'pending',
      changes: [
        {
          id: 'b1',
          kind: 'changed',
          index: 0,
          before: { id: 'b1', type: 'p', children: [{ text: 'Old intro sentence.' }] },
          after: { id: 'b1', type: 'p', children: [{ text: 'Sharper intro sentence.' }] },
        },
        {
          id: 'b2',
          kind: 'added',
          index: 1,
          after: { id: 'b2', type: 'h2', children: [{ text: 'Next Steps' }] },
        },
      ],
    };
    useLocalAgentStore.setState({ turns: [turn], running: false });

    render(
      <MotionConfig reducedMotion="user">
        <TurnReviewRow turn={turn} />
      </MotionConfig>,
    );

    expect(screen.getByRole('button', { name: 'Changed 2 blocks' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Diff/ }));
    expect(screen.getByText('Paragraph')).toBeInTheDocument();
    expect(screen.getByText('Edited')).toBeInTheDocument();
    expect(screen.getByText('Heading 2')).toBeInTheDocument();
    expect(screen.getByText('Added')).toBeInTheDocument();
    expect(screen.getByText('Old')).toBeInTheDocument();
    expect(screen.getByText('Sharper')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Keep edits' }));
    expect(useLocalAgentStore.getState().turns[0]?.review).toBe('accepted');
  });

  it('undoes pending block changes back through the document bridge', () => {
    let blocks = [
      { id: 'b1', type: 'p', children: [{ text: 'Updated text.' }] },
    ];
    setDocumentBridge({
      read: () => blocks,
      apply: (ops) => {
        blocks = runUndoOps(blocks, ops) as typeof blocks;
      },
    });
    const turn: AgentTurn = {
      id: 'turn-undo',
      agent: 'claude',
      prompt: 'Rewrite',
      items: [],
      status: 'done',
      review: 'pending',
      changes: [
        {
          id: 'b1',
          kind: 'changed',
          index: 0,
          before: { id: 'b1', type: 'p', children: [{ text: 'Original text.' }] },
          after: { id: 'b1', type: 'p', children: [{ text: 'Updated text.' }] },
        },
      ],
    };
    useLocalAgentStore.setState({ turns: [turn], running: false });
    render(
      <MotionConfig reducedMotion="user">
        <TurnReviewRow turn={turn} />
      </MotionConfig>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Undo turn' }));
    expect(blocks[0]?.children[0]?.text).toBe('Original text.');
    expect(useLocalAgentStore.getState().turns[0]?.review).toBe('undone');
    setDocumentBridge(undefined);
  });
});

describe('Reply timeline, AgentHistory and AgentSetup', () => {
  it('folds multi-step replies and expands them on click', () => {
    const turn: AgentTurn = {
      id: 'turn-steps',
      agent: 'claude',
      prompt: 'Polish',
      items: [
        { kind: 'step', step: { id: '1', name: 'underleaf_read', action: 'document_read', status: 'done' } },
        { kind: 'step', step: { id: '2', name: 'underleaf_apply', status: 'done' } },
        { kind: 'text', text: 'Polished the opening.' },
      ],
      status: 'done',
      startedAt: 1000,
      endedAt: 5000,
    };
    const editor = createPlateEditor({ value: [{ id: 'p1', type: 'p', children: [{ text: 'Polished.' }] }] });
    render(
      <Plate editor={editor}>
        <MotionConfig reducedMotion="user">
          <Request turn={turn} />
          <Reply turn={turn} isLatest />
        </MotionConfig>
      </Plate>,
    );
    const foldButton = screen.getByRole('button', { name: /Read the document · Edited the document/ });
    expect(foldButton).toBeInTheDocument();
    fireEvent.click(foldButton);
    expect(screen.getByRole('list', { name: 'Steps' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fold steps' }));
    expect(screen.getByRole('button', { name: /Read the document · Edited the document/ })).toBeInTheDocument();
  });

  it('shows a failed step as an error only when the run ended without making it good', () => {
    const error = 'Invalid input: expected object, received null (at operations.0).';
    const failed = { kind: 'step', step: { id: 's1', name: 'underleaf_apply', status: 'failed', error } } as const;
    const fixed = { kind: 'step', step: { id: 's2', name: 'underleaf_apply', status: 'done' } } as const;
    const said = { kind: 'text', text: 'Trying again.' } as const;
    const show = (items: AgentTurn['items'], status: AgentTurn['status']) => {
      const editor = createPlateEditor({ value: [{ id: 'p1', type: 'p', children: [{ text: 'A' }] }] });
      const turn: AgentTurn = { id: 't', agent: 'antigravity', prompt: 'Write', items, status, startedAt: 1000 };
      const view = render(<Plate editor={editor}><MotionConfig reducedMotion="user"><Reply turn={turn} isLatest /></MotionConfig></Plate>);
      const label = screen.getByText('Tried editing the document');
      const red = label.className.includes('text-destructive');
      const reason = view.container.textContent?.includes('nothing was changed') ?? false;
      expect(view.container.textContent).not.toContain('operations.0');
      view.unmount();
      return { red, reason };
    };
    expect(show([failed], 'running')).toEqual({ red: false, reason: false });
    // Made good later, after the agent said something.
    expect(show([failed, said, fixed], 'done')).toEqual({ red: false, reason: false });
    expect(show([failed], 'done')).toEqual({ red: true, reason: true });
    // A comment is not the edit made good.
    const comment = { kind: 'step', step: { id: 's3', name: 'underleaf_apply', action: 'comment', status: 'done' } } as const;
    expect(show([failed, said, comment], 'done')).toEqual({ red: true, reason: true });
  });

  it('filters and opens saved chats in AgentHistory', () => {
    const chats: SavedChat[] = Array.from({ length: 6 }, (_, i) => ({
      id: `c-${i}`,
      title: i === 0 ? 'Fix citations' : `Chat ${i}`,
      agent: 'claude',
      createdAt: Date.now() - i * 1000,
      updatedAt: Date.now() - i * 1000,
      turns: [{ id: `t-${i}`, agent: 'claude', prompt: 'Hi', items: [], status: 'done' }],
    }));
    const onOpen = vi.fn();
    render(
      <MotionConfig reducedMotion="user">
        <AgentHistory chats={chats} current={chats[5]} disabled={false} onOpen={onOpen} onDelete={vi.fn()} />
      </MotionConfig>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Chat history' }));
    fireEvent.change(screen.getByLabelText('Filter earlier chats'), { target: { value: 'citations' } });
    fireEvent.click(screen.getByRole('button', { name: /^Claude Fix citations/ }));
    expect(onOpen).toHaveBeenCalledWith('c-0');
  });

  it('renders AgentSetup with Chipi and setup CTA', () => {
    render(
      <MotionConfig reducedMotion="user">
        <AgentSetup />
      </MotionConfig>,
    );
    expect(screen.getByRole('img', { name: 'No assistant connected' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set up an assistant' })).toBeInTheDocument();
  });
});
