import { describe, expect, it, vi } from 'vitest';

import { agentStepLabel } from './agent-step-label';
import { applyAgentEvent, type AgentTurn } from './local-agent-store';

const turn: AgentTurn = { id: 't', agent: 'claude', prompt: 'Fix it', items: [], status: 'running' };

describe('applyAgentEvent', () => {
  it('records text and steps in order, then settles the turn', () => {
    let next = applyAgentEvent(turn, { type: 'tool', id: 'a', name: 'underleaf_read', action: 'document_read' });
    next = applyAgentEvent(next, { type: 'tool-result', id: 'a', ok: true });
    next = applyAgentEvent(next, { type: 'tool', id: 'b', name: 'underleaf_apply' });
    next = applyAgentEvent(next, { type: 'text', text: 'Fixed the typo.' });
    next = applyAgentEvent(next, { type: 'done', ok: true });
    expect(next.status).toBe('done');
    expect(next.items).toEqual([
      { kind: 'step', step: { id: 'a', name: 'underleaf_read', action: 'document_read', status: 'done' } },
      // Still running when the turn ended: it finished with the turn.
      { kind: 'step', step: { id: 'b', name: 'underleaf_apply', status: 'done' } },
      { kind: 'text', text: 'Fixed the typo.' },
    ]);
  });

  it('keeps failures and cancellation apart', () => {
    const failedStep = applyAgentEvent(applyAgentEvent(turn, { type: 'tool', id: 'a', name: 'underleaf_apply' }), { type: 'tool-result', id: 'a', ok: false, error: 'STALE_REVISION' });
    expect(failedStep.items[0]).toEqual({ kind: 'step', step: { id: 'a', name: 'underleaf_apply', status: 'failed', error: 'STALE_REVISION' } });
    expect(applyAgentEvent(turn, { type: 'done', ok: false, error: 'Not signed in' })).toMatchObject({ status: 'failed', error: 'Not signed in' });
    expect(applyAgentEvent(turn, { type: 'done', ok: false, cancelled: true }).status).toBe('cancelled');
  });

  it('merges consecutive streamed text chunks while keeping separate messages apart', () => {
    let next = applyAgentEvent(turn, { type: 'text', text: 'Hello ' });
    next = applyAgentEvent(next, { type: 'text', text: 'world!', append: true });
    next = applyAgentEvent(next, { type: 'text', text: 'Next message.' });
    next = applyAgentEvent(next, { type: 'tool', id: 'a', name: 'underleaf_read' });
    next = applyAgentEvent(next, { type: 'text', text: 'After tool.', append: true });
    expect(next.items).toEqual([
      { kind: 'text', text: 'Hello world!' },
      { kind: 'text', text: 'Next message.' },
      { kind: 'step', step: { id: 'a', name: 'underleaf_read', status: 'running' } },
      { kind: 'text', text: 'After tool.' },
    ]);
  });
});

describe('agentStepLabel', () => {
  it('names steps in plain words, by tense', () => {
    expect(agentStepLabel({ id: '1', name: 'underleaf_read', action: 'document_read', status: 'running' })).toBe('Reading the document…');
    expect(agentStepLabel({ id: '1', name: 'underleaf_read', action: 'document_check_against', status: 'done' })).toBe('Checked the document');
    expect(agentStepLabel({ id: '1', name: 'underleaf_apply', status: 'failed' })).toBe('Tried editing the document');
    expect(agentStepLabel({ id: '1', name: 'shell', action: 'cat SKILL.md', status: 'done' })).toBe('Ran a command');
    expect(agentStepLabel({ id: '1', name: 'mystery', action: 'x', status: 'done' })).toBe('Worked on it');
    // Antigravity reports a free-text title; the raw tool and file names never show.
    expect(agentStepLabel({ id: '1', name: 'Run mcp_underleaf_underleaf_read', action: 'document_read', status: 'done' })).toBe('Read the document');
    expect(agentStepLabel({ id: '1', name: 'Run mcp_underleaf_underleaf_apply', action: 'suggest_change', status: 'done' })).toBe('Suggested an edit');
    expect(agentStepLabel({ id: '1', name: 'underleaf_document', action: 'export_pdf', status: 'done' })).toBe('Exported the PDF');
    expect(agentStepLabel({ id: '1', name: 'file_change', status: 'running' })).toBe('Changing files…');
    expect(agentStepLabel({ id: '1', name: 'underleaf_sources', action: 'search', status: 'done' })).toBe('Read your files');
    expect(agentStepLabel({ id: '1', name: 'underleaf/underleaf_sources', action: 'list', status: 'running' })).toBe('Looking through your files…');
    // A path that mentions Underleaf is not one of its tools.
    expect(agentStepLabel({ id: '1', name: 'ReadFolder /Users/a/Underleaf/Documents', status: 'done' })).toBe('Worked on it');
    expect(agentStepLabel({ id: '1', name: 'Read Untitled.assets/shot.png', status: 'done' })).toBe('Worked on it');
  });
});

describe('turn timing and step summaries', () => {
  it('stamps when a turn settles', () => {
    expect(applyAgentEvent({ ...turn, startedAt: 1_000 }, { type: 'done', ok: true }, 15_000)).toMatchObject({ status: 'done', startedAt: 1_000, endedAt: 15_000 });
  });

  it('names step kinds and folds repeated steps into one summary', async () => {
    const { agentStepKind } = await import('./agent-step-label');
    const { stepSummary } = await import('./agent-turn');
    expect(agentStepKind({ name: 'underleaf_read', action: 'document_check_against' })).toBe('check');
    expect(agentStepKind({ name: 'underleaf_apply' })).toBe('edit');
    expect(agentStepKind({ name: 'underleaf_run' })).toBe('shell');
    expect(agentStepKind({ name: 'Run mcp_underleaf_underleaf_run' })).toBe('shell');
    expect(agentStepKind({ name: 'shell' })).toBe('shell');
    const steps = [
      { id: '1', name: 'underleaf_read', action: 'document_read', status: 'done' as const },
      { id: '2', name: 'underleaf_apply', status: 'done' as const },
      { id: '3', name: 'underleaf_apply', status: 'done' as const },
    ];
    expect(stepSummary(steps)).toBe('Read the document · Edited the document ×2');
  });
});

describe('message queue', () => {
  it('runs messages sent while busy in order, and holds them after a stop', async () => {
    vi.resetModules();
    const order: string[] = [];
    let release: (() => void) | undefined;
    vi.doMock('./local-agent-client', () => ({
      runLocalAgent: (request: { prompt: string }, onEvent: (event: unknown) => void, signal: AbortSignal) => new Promise<void>((resolve) => {
        order.push(request.prompt);
        const finish = () => { onEvent({ type: 'done', ok: true }); resolve(); };
        if (request.prompt === 'first') release = finish;
        else if (request.prompt === 'blocked') signal.addEventListener('abort', () => resolve());
        else finish();
      }),
    }));
    const { useLocalAgentStore } = await import('./local-agent-store');
    const store = useLocalAgentStore;
    const first = store.getState().send({ sessionId: 's', prompt: 'first' });
    await store.getState().send({ sessionId: 's', prompt: 'second' });
    await store.getState().send({ sessionId: 's', prompt: 'third' });
    expect(store.getState().queue.map((item) => item.prompt)).toEqual(['second', 'third']);
    const [second] = store.getState().queue;
    store.getState().editQueued(second!.id, 'second, reworded');
    release!();
    await first;
    expect(order).toEqual(['first', 'second, reworded', 'third']);
    expect(store.getState().queue).toEqual([]);
    expect(store.getState().running).toBe(false);

    const blocked = store.getState().send({ sessionId: 's', prompt: 'blocked' });
    await store.getState().send({ sessionId: 's', prompt: 'later' });
    store.getState().stop();
    await blocked;
    expect(store.getState().queue.map((item) => item.prompt)).toEqual(['later']);
    expect(store.getState().queuePaused).toBe(true);
    store.getState().resumeQueue();
    await vi.waitFor(() => expect(order.at(-1)).toBe('later'));
    vi.doUnmock('./local-agent-client');
  });
});

describe('accept and undo', () => {
  it('records what a turn changed and rolls it back', async () => {
    vi.resetModules();
    const p = (id: string, text: string) => ({ id, type: 'p', children: [{ text }] });
    let doc: ReturnType<typeof p>[] = [p('a', 'one'), p('b', 'two')];
    let settings: Record<string, unknown> = { title: 'Doc', publishing: { fontSize: 11 } };
    vi.doMock('./local-agent-client', () => ({
      runLocalAgent: async (_request: unknown, onEvent: (event: unknown) => void) => {
        const { reportOutsideChange } = await import('@/features/desktop-editor/apply-outside');
        // The person types in "b" while the agent works: that is not the agent's change.
        doc = [p('a', 'one'), p('b', 'two typed')];
        const before = doc;
        const metaBefore = settings;
        doc = [p('b', 'two typed'), p('a', 'one!'), p('c', 'new')];
        settings = { title: 'Renamed', publishing: { fontSize: 11 } };
        reportOutsideChange({ before, after: doc, metaBefore, metaAfter: settings });
        onEvent({ type: 'done', ok: true });
      },
    }));
    const { setDocumentBridge } = await import('./document-bridge');
    const { runUndoOps } = await import('./turn-changes');
    setDocumentBridge({
      read: () => doc,
      apply: (ops) => { doc = runUndoOps(doc, ops) as typeof doc; },
      readSettings: () => settings,
      applySettings: (next) => { settings = { ...settings, ...next }; },
    });
    const { useLocalAgentStore } = await import('./local-agent-store');
    const store = useLocalAgentStore;
    await store.getState().send({ sessionId: 's', prompt: 'edit' });
    const [turn] = store.getState().turns;
    expect(turn!.review).toBe('pending');
    expect(turn!.changes).toHaveLength(2);
    expect(turn!.order).toBeDefined();
    expect(turn!.settings).toBeDefined();
    store.getState().undoTurn(turn!.id);
    expect(doc).toEqual([p('a', 'one'), p('b', 'two typed')]);
    expect(settings.title).toBe('Doc');
    expect(store.getState().turns[0]!.review).toBe('undone');
    setDocumentBridge(undefined);
    vi.doUnmock('./local-agent-client');
  });
});

describe('unrecoveredFailures', () => {
  it('drops a failure the agent made good with the same tool later', async () => {
    const { unrecoveredFailures } = await import('./agent-step-label');
    const steps = [
      { id: '1', name: 'underleaf_apply', status: 'failed' as const, error: 'STALE_REVISION' },
      { id: '2', name: 'underleaf_read', status: 'done' as const },
      { id: '3', name: 'underleaf_apply', status: 'done' as const },
      { id: '4', name: 'web_search', status: 'failed' as const },
    ];
    expect(unrecoveredFailures(steps).map((step) => step.id)).toEqual(['4']);
  });
});

describe('attachments and source folders', () => {
  it('sends the attached files and the document folders with a request, and shows the files on the turn', async () => {
    vi.resetModules();
    const requests: Array<Record<string, unknown>> = [];
    vi.doMock('./local-agent-client', () => ({
      runLocalAgent: async (request: Record<string, unknown>, onEvent: (event: unknown) => void) => {
        requests.push(request);
        onEvent({ type: 'done', ok: true });
      },
    }));
    const { useLocalAgentStore } = await import('./local-agent-store');
    const store = useLocalAgentStore;
    await store.getState().send({ sessionId: 'file:/docs/Heart.underleaf', prompt: 'warm up' });
    store.getState().addSource('/research/heart');
    store.getState().addSource('/research/heart');
    const scan = { path: '/docs/Heart.assets/attachments/a1-scan.png', name: 'scan.png', kind: 'image' as const, url: 'Heart.assets/attachments/a1-scan.png' };
    await store.getState().send({ sessionId: 'file:/docs/Heart.underleaf', prompt: 'Place it', attachments: [scan] });
    expect(requests[0]).not.toHaveProperty('attachments');
    expect(requests[1]).toMatchObject({ attachments: [{ path: scan.path, name: 'scan.png' }], sources: ['/research/heart'] });
    expect(store.getState().turns.at(-1)?.attachments).toEqual([{ name: 'scan.png', kind: 'image', url: scan.url }]);
    store.getState().removeSource('/research/heart');
    expect(store.getState().sources).toEqual([]);
    vi.doUnmock('./local-agent-client');
  });
});
